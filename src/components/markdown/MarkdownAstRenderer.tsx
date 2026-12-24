import {
  createElement,
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import clsx from 'clsx'
import type {
  BlockContent,
  DefinitionContent,
  List as ListNode,
  PhrasingContent,
  Root,
  Table as TableNode,
} from 'mdast'
import { CitationLink } from '../search/CitationLink.js'
import { Callout } from './Callout.js'
import { CodeBlock } from './CodeBlock.js'
import { ImageAsLink, Link } from './Link.js'
import { InlineMath, MathBlock } from './MathFormula.js'

const Html = memo(function Html({ value }: { value: string }) {
  if (/^<br\s*\/?>$/i.test(value)) {
    return <br />
  }
  return <span className="ds-markdown-html">{value}</span>
})

const List = memo(function List({
  node,
  loading,
  idPrefix,
}: {
  node: ListNode
  loading: boolean
  idPrefix?: string
}) {
  const ListTag = node.ordered ? 'ol' : 'ul'
  return (
    <ListTag start={node.ordered ? node.start || undefined : undefined}>
      {node.children.map((child, index) => {
        // GFM: task item 的 checked 为 boolean；普通 listItem 为 null
        const checked = child.checked
        const isTaskItem = typeof checked === 'boolean'
        return (
          <li key={index} className={isTaskItem ? 'ds-markdown-task-list-item' : undefined}>
            {isTaskItem ? (
              // □ U+25A1 / ☑ U+2611
              <span className="ds-markdown-task-checkbox">{checked ? '☑  ' : '□  '}</span>
            ) : null}
            <MarkdownBlockContentOrDefinitionContent
              nodes={child.children}
              loading={loading}
              idPrefix={idPrefix}
            />
          </li>
        )
      })}
    </ListTag>
  )
})

const Table = memo(function Table({ node }: { node: TableNode }) {
  const columnCount = node.children[0]?.children.length
  return (
    <div className="markdown-table-frame">
      <div className="markdown-table-wrapper">
        <table>
          {node.children[0] ? (
            <thead>
              <tr>
                {node.children[0].children.map((cell, cellIndex) => {
                  return (
                    <th key={cellIndex}>
                      <MarkdownPhrasingContent nodes={cell.children} />
                    </th>
                  )
                })}
              </tr>
            </thead>
          ) : null}
          {node.children[1] ? (
            <tbody>
              {node.children.slice(1).map((row, rowIndex) => {
                const curColumnCount = row.children.length || 0
                return (
                  <tr key={rowIndex}>
                    {row.children.map((cell, cellIndex) => {
                      return (
                        <td key={cellIndex}>
                          <MarkdownPhrasingContent nodes={cell.children} />
                        </td>
                      )
                    })}
                    {/* 补齐到列数 */}
                    {Array.from({ length: columnCount - curColumnCount }).map((_, idx) => (
                      <td key={`ptd_${idx}`} />
                    ))}
                  </tr>
                )
              })}
            </tbody>
          ) : null}
        </table>
      </div>
    </div>
  )
})

const MarkdownPhrasingContent = memo(function MarkdownPhrasingContent({
  nodes,
}: {
  nodes: PhrasingContent[]
}) {
  return (
    <>
      {nodes.map((node, index) => {
        return (
          <MarkdownPhrasingContentItem
            key={node.type === 'streamFade' ? node.fadeKey : index}
            node={node}
          />
        )
      })}
    </>
  )
})

const MarkdownPhrasingContentItem = memo(function MarkdownPhrasingContentItem({
  node,
}: {
  node: PhrasingContent
}) {
  switch (node.type) {
    case 'inlineMath':
      return <InlineMath value={node.value} />
    case 'break':
      return <br />
    case 'emphasis':
      return (
        <em>
          <MarkdownPhrasingContent nodes={node.children} />
        </em>
      )
    case 'image':
      return <ImageAsLink node={node} />
    case 'html':
      return <Html value={node.value} />
    case 'inlineCode':
      return <code>{node.value}</code>
    case 'link':
      return (
        <Link node={node}>
          <MarkdownPhrasingContent nodes={node.children} />
        </Link>
      )
    case 'strong':
      return (
        <strong>
          <MarkdownPhrasingContent nodes={node.children} />
        </strong>
      )
    case 'text':
      return <TextContent>{node.value}</TextContent>
    case 'citation':
      return <CitationLink source={node.source} />
    case 'streamFade':
      return <span className="ds-stream-fade">{node.value}</span>
    default:
      // 删除线、脚注、引用式链接已在解析时换成文本
      return null
  }
})

// 按 \n 拆行插 <br>：源文每个换行（含软换行）都渲染为视觉换行
const TextContent = memo(function TextContent({ children }: { children: string }) {
  const result: ReactNode[] = []
  children.split(/\r?\n/).forEach((line, index) => {
    result.push(<span key={index + 's'}>{line}</span>, <br key={index + 'br'} />)
  })
  result.pop()
  return result
})

/** 提取标题纯文本，供右侧页边目录使用。 */
const phrasingText = (nodes: readonly PhrasingContent[]): string =>
  nodes
    .map((node) => {
      if ('value' in node && typeof node.value === 'string') {
        return node.value
      }
      if ('children' in node && Array.isArray(node.children)) {
        return phrasingText(node.children as PhrasingContent[])
      }
      return ''
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()

const MarkdownBlockContentOrDefinitionContent = memo(
  function MarkdownBlockContentOrDefinitionContent({
    nodes,
    loading,
    idPrefix,
  }: {
    nodes: Array<BlockContent | DefinitionContent>
    loading: boolean
    idPrefix?: string
  }) {
    return nodes.map((node, index) => {
      switch (node.type) {
        case 'math':
          return <MathBlock key={index} value={node.value} />
        case 'thematicBreak':
          return <hr key={index} />
        case 'blockquote':
          return (
            <blockquote key={index}>
              <MarkdownBlockContentOrDefinitionContent
                nodes={node.children}
                loading={loading}
                idPrefix={idPrefix}
              />
            </blockquote>
          )
        case 'callout':
          return (
            <Callout key={index} kind={node.kind}>
              <MarkdownBlockContentOrDefinitionContent
                nodes={node.children}
                loading={loading}
                idPrefix={idPrefix}
              />
            </Callout>
          )
        case 'html':
          return <Html key={index} value={node.value} />
        case 'heading':
          return node.children.length === 0
            ? null
            : createElement(
                `h${node.depth}`,
                { key: index, id: idPrefix ? `${idPrefix}-h-${index}` : undefined },
                <MarkdownPhrasingContent nodes={node.children} />
              )
        case 'paragraph':
          return (
            <p key={index} className="ds-markdown-paragraph">
              <MarkdownPhrasingContent nodes={node.children} />
            </p>
          )
        case 'code':
          return (
            <CodeBlock
              key={index}
              code={node.value}
              infostring={node.lang || 'text'}
              loading={loading}
            />
          )
        case 'table':
          return <Table node={node} key={index} />
        case 'list':
          return <List key={index} node={node} loading={loading} idPrefix={idPrefix} />
        default:
          // 脚注与定义已在解析时换成段落
          return null
      }
    })
  }
)

export const MarkdownAstRenderer = memo(function MarkdownAstRenderer({
  ast,
  onUpdate,
  className,
  loading = false,
  marginToc = false,
}: {
  ast: Root
  className?: string
  loading?: boolean
  marginToc?: boolean
  /**
   * layoutEffect 之后触发 -> 进行页面滚动
   */
  onUpdate: () => void
}) {
  const onUpdateRef = useRef<() => void>(() => 0)
  onUpdateRef.current = onUpdate
  useLayoutEffect(() => {
    onUpdateRef.current()
  }, [ast.children])

  const idPrefix = useId().replace(/:/g, '')
  const headings = useMemo(() => {
    if (!marginToc) {
      return []
    }
    return (ast.children as Array<BlockContent | DefinitionContent>).flatMap((node, index) => {
      if (node.type !== 'heading' || node.depth < 2 || node.depth > 3) {
        return []
      }
      const text = phrasingText(node.children)
      return text ? [{ id: `${idPrefix}-h-${index}`, depth: node.depth, text }] : []
    })
  }, [ast.children, idPrefix, marginToc])
  const [activeHeading, setActiveHeading] = useState('')

  useEffect(() => {
    if (headings.length === 0) {
      return
    }
    setActiveHeading(headings[0].id)
    if (typeof IntersectionObserver !== 'function') {
      return
    }
    const elements = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => element !== null)
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const first = visible[0]?.target.id
        if (first) {
          setActiveHeading(first)
        }
      },
      { rootMargin: '-10% 0px -70% 0px', threshold: 0 }
    )
    elements.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [headings])

  const showToc = marginToc && !loading && headings.length >= 2

  return useMemo(
    () => (
      <div className={clsx('ds-markdown-frame', showToc && 'ds-markdown-frame-has-toc')}>
        <div className={clsx('ds-markdown', loading && 'ds-markdown-streaming', className)}>
          {/* 解析器在根节点下产出块级内容。 */}
          <MarkdownBlockContentOrDefinitionContent
            nodes={ast.children as Array<BlockContent | DefinitionContent>}
            loading={loading}
            idPrefix={idPrefix}
          />
        </div>
        {showToc ? (
          <nav className="ds-markdown-margin-toc" aria-label="回答目录">
            <span className="ds-markdown-margin-toc-label">Contents</span>
            {headings.map((heading) => (
              <button
                key={heading.id}
                type="button"
                className="ds-markdown-toc-item"
                data-depth={heading.depth}
                data-active={activeHeading === heading.id ? 'true' : undefined}
                onClick={() => {
                  setActiveHeading(heading.id)
                  document.getElementById(heading.id)?.scrollIntoView({
                    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                      ? 'auto'
                      : 'smooth',
                    block: 'start',
                  })
                }}
              >
                <span className="ds-markdown-toc-tick" aria-hidden="true" />
                <span className="ds-markdown-toc-text">{heading.text}</span>
              </button>
            ))}
          </nav>
        ) : null}
      </div>
    ),
    [activeHeading, ast.children, className, headings, idPrefix, loading, showToc]
  )
})
