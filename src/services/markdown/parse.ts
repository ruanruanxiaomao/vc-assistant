import type {
  BlockContent,
  DefinitionContent,
  Node as MdAstNode,
  Nodes,
  Parent,
  Paragraph,
  RootContent,
  Root,
  Text,
} from 'mdast'
import { findAndReplace } from 'mdast-util-find-and-replace'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { mathFromMarkdown } from 'mdast-util-math'
import { gfm } from 'micromark-extension-gfm'
import { math } from 'micromark-extension-llm-math'
import type { Source } from '../chat/view.js'

/** 正文里的 [citation:N]，已换成对应来源 */
export interface CitationNode extends MdAstNode {
  type: 'citation'
  source: Source
}

/** 流式新增的文本片段：单独包一层用于淡入动效 */
export interface StreamFadeNode extends MdAstNode {
  type: 'streamFade'
  value: string
  fadeKey: string
}

export type CalloutKind =
  | 'note'
  | 'conclusion'
  | 'verified'
  | 'evidence'
  | 'preliminary'
  | 'source'
  | 'warning'
  | 'limitation'

/** `> [!已证实]` 等提示块：渲染为带语义图标和颜色的信息卡 */
export interface CalloutNode extends MdAstNode {
  type: 'callout'
  kind: CalloutKind
  children: Array<BlockContent | DefinitionContent>
}

export type StreamFadeSegment = {
  start: number
  end: number
  key: string
}

declare module 'mdast' {
  interface RootContentMap {
    citation: CitationNode
    callout: CalloutNode
  }

  interface BlockContentMap {
    callout: CalloutNode
  }

  interface PhrasingContentMap {
    citation: CitationNode
    streamFade: StreamFadeNode
  }
}

type AstNode = Nodes | StreamFadeNode

const text = (value: string): Text => ({ type: 'text', value })

/**
 * 解析正文，并把渲染器不单独处理的节点提前换掉，渲染时无需再读原文：
 * - 传入 sources 时，[citation:N] 换成角标节点，找不到来源的直接去掉
 * - disableLink 时链接只保留文字
 * - 删除线保留原样的 ~ 定界符，脚注、引用式链接与定义显示原文
 */
import { normalizeWorkspacePath } from '../workspacePath.js'

const WORKSPACE_CITATION = /\[来源[:：]\s*([^\]\n]+?)\s*\]/g

const CALLOUT_KINDS: Record<string, CalloutKind> = {
  结论: 'conclusion',
  核心结论: 'conclusion',
  总结: 'conclusion',
  summary: 'conclusion',
  key: 'conclusion',
  conclusion: 'conclusion',
  takeaway: 'conclusion',
  已证实: 'verified',
  已确认: 'verified',
  verified: 'verified',
  证据: 'evidence',
  研究发现: 'evidence',
  evidence: 'evidence',
  初步证据: 'preliminary',
  待验证: 'preliminary',
  推测: 'preliminary',
  preliminary: 'preliminary',
  tip: 'preliminary',
  来源: 'source',
  参考: 'source',
  原始论文: 'source',
  论文: 'source',
  学术来源: 'source',
  source: 'source',
  reference: 'source',
  注意: 'warning',
  警告: 'warning',
  重要: 'warning',
  warning: 'warning',
  caution: 'warning',
  important: 'warning',
  局限: 'limitation',
  研究局限: 'limitation',
  limitation: 'limitation',
  limitations: 'limitation',
  note: 'note',
}

const resolveCalloutKind = (raw: string): CalloutKind | undefined =>
  CALLOUT_KINDS[raw.trim().toLowerCase()]

const CALLOUT_MARKER = /^\[!([^\]\n]{1,24})\]\s*/

const stripCalloutMarker = (paragraph: Paragraph, markerLength: number) => {
  const head = paragraph.children[0]
  if (!head || head.type !== 'text') {
    return
  }
  const rest = head.value.slice(markerLength)
  if (rest) {
    head.value = rest
  } else {
    paragraph.children.shift()
  }
  while (paragraph.children[0]?.type === 'break') {
    paragraph.children.shift()
  }
  const firstText = paragraph.children[0]
  if (firstText?.type === 'text') {
    firstText.value = firstText.value.replace(/^\s+/, '')
    if (!firstText.value) {
      paragraph.children.shift()
    }
  }
}

const calloutFromBlockquote = (node: RootContent): CalloutNode | null => {
  if (node.type !== 'blockquote' || node.children.length === 0) {
    return null
  }
  const first = node.children[0]
  if (first.type !== 'paragraph') {
    return null
  }
  const head = first.children[0]
  if (!head || head.type !== 'text') {
    return null
  }
  const match = head.value.match(CALLOUT_MARKER)
  const kind = match ? resolveCalloutKind(match[1]) : undefined
  if (!match || !kind) {
    return null
  }
  stripCalloutMarker(first, match[0].length)
  if (first.children.length === 0) {
    node.children.shift()
  }
  return { type: 'callout', kind, children: node.children, position: node.position }
}

/** 把 `> [!类型] 内容` 形式的引用块提升为语义提示卡；未知类型保持普通引用。 */
const convertCallouts = (root: Root) => {
  root.children = root.children.map((node) => calloutFromBlockquote(node) ?? node)
}

export function toMdAst(
  input: string,
  {
    sources,
    disableLink,
    streamFade,
  }: { sources: Source[] | undefined; disableLink: boolean; streamFade?: StreamFadeSegment[] }
): Root {
  const ast = fromMarkdown(input, {
    extensions: [
      // codeIndented 语法导致有前导空格的列表无法正常渲染
      { ...gfm(), disable: { null: ['codeIndented'] } },
      math({ singleDollarTextMath: true }),
    ],
    mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
  })
  convertCallouts(ast)
  findAndReplace(
    ast,
    [
      WORKSPACE_CITATION,
      (match: string, rawPath: string) => {
        let path: string
        try {
          path = normalizeWorkspacePath(rawPath)
        } catch {
          return match
        }
        if (!path) {
          return match
        }
        const label = path.split('/').at(-1) ?? path
        return {
          type: 'link',
          url: `vc-file:${encodeURIComponent(path)}`,
          title: path,
          children: [text(`来源：${label}`)],
        }
      },
    ],
    { ignore: ['code', 'inlineCode', 'link', 'linkReference', 'definition', 'image'] }
  )
  if (sources) {
    const sourcesByIndex = new Map(sources.map((source) => [source.index, source]))
    findAndReplace(
      ast,
      [
        /\[citation:(\d+)\]/g,
        (_: string, index: string): CitationNode | '' => {
          const source = sourcesByIndex.get(Number(index))
          return source ? { type: 'citation', source } : ''
        },
      ],
      { ignore: ['linkReference'] }
    )
  }
  const raw = (node: AstNode) => input.slice(node.position?.start.offset, node.position?.end.offset)
  // 先处理子节点，再按需把当前节点换成若干节点
  const simplify = (node: AstNode): AstNode[] => {
    if ('children' in node) {
      ;(node as Parent).children = node.children.flatMap(simplify) as RootContent[]
    }
    switch (node.type) {
      case 'link':
        return disableLink ? node.children : [node]
      case 'delete': {
        // 解析器保证首尾定界符等长
        const delimiter = raw(node).match(/^~+/)?.[0] ?? ''
        return [text(delimiter), ...node.children, text(delimiter)]
      }
      case 'footnoteReference':
      case 'imageReference':
      case 'linkReference':
        return [text(raw(node))]
      case 'footnoteDefinition':
      case 'definition':
        return [{ type: 'paragraph', children: [text(raw(node))] }]
      default:
        return [node]
    }
  }
  simplify(ast)
  if (streamFade && streamFade.length > 0) {
    applyStreamFade(ast, streamFade)
  }
  return ast
}

/** 把一段文本按流式片段切成普通文本与 streamFade 节点；不匹配源码偏移时返回 null。 */
const fadeTextNode = (child: Text, segments: StreamFadeSegment[]): AstNode[] | null => {
  const start = child.position?.start.offset
  const end = child.position?.end.offset
  const value = child.value
  if (start === undefined || end === undefined || end - start !== value.length) {
    return null
  }
  const overlapping = segments.filter((segment) => segment.end > start && segment.start < end)
  if (overlapping.length === 0) {
    return null
  }
  const pieces: AstNode[] = []
  let cursor = 0
  for (const segment of overlapping) {
    const from = Math.max(cursor, segment.start - start, 0)
    const to = Math.min(segment.end - start, value.length)
    if (to <= from) {
      continue
    }
    if (from > cursor) {
      pieces.push(text(value.slice(cursor, from)))
    }
    pieces.push({
      type: 'streamFade',
      value: value.slice(from, to),
      fadeKey: `${segment.key}:${start + from}`,
    })
    cursor = to
  }
  if (pieces.length === 0) {
    return null
  }
  if (cursor < value.length) {
    pieces.push(text(value.slice(cursor)))
  }
  return pieces
}

/**
 * 把本轮流式新增的文本按源文偏移切成 streamFade 节点，交给渲染层做淡入；
 * 与源码长度不一致的转义文本直接跳过，避免把历史内容重新包一遍动画。
 */
const applyStreamFade = (node: AstNode, segments: StreamFadeSegment[]) => {
  if (!('children' in node)) {
    return
  }
  const parent = node as Parent
  const next: AstNode[] = []
  for (const child of parent.children) {
    if (child.type === 'text') {
      const pieces = fadeTextNode(child as Text, segments)
      if (pieces) {
        next.push(...pieces)
        continue
      }
    } else if (
      child.type !== 'code' &&
      child.type !== 'inlineCode' &&
      child.type !== 'definition'
    ) {
      applyStreamFade(child, segments)
    }
    next.push(child)
  }
  ;(parent as Parent).children = next as unknown as RootContent[]
}
