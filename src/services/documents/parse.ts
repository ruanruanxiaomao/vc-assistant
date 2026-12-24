import JSZip from 'jszip'
import mammoth from 'mammoth'
import * as XLSX from 'xlsx'
import { MAX_EXTRACTED_TEXT_BYTES, type DocumentFormat, type ParsedDocument } from './types.js'

const MAX_SLIDES = 300
const MAX_SHEETS = 50
const MAX_SHEET_ROWS = 3000
const MAX_SHEET_COLUMNS = 120
const MAX_EPUB_CHAPTERS = 300

const textEncoder = new TextEncoder()

const appendLimited = (current: string, addition: string) => {
  const next = current + addition
  if (textEncoder.encode(next).byteLength > MAX_EXTRACTED_TEXT_BYTES) {
    throw new Error('文档提取文本超过 2MB 上限')
  }
  return next
}

const decodeUtf8 = (bytes: Uint8Array) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('文件不是 UTF-8 文本')
  }
}

const blockElements = new Set([
  'address',
  'article',
  'blockquote',
  'div',
  'dl',
  'dt',
  'dd',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tr',
  'ul',
])

const normalizeInline = (value: string) =>
  value.replace(/[ \t\f\v]+/g, ' ').replace(/\n{3,}/g, '\n\n')

const htmlToText = (html: string) => {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  parsed
    .querySelectorAll('script,style,noscript,iframe,svg,object,embed')
    .forEach((node) => node.remove())
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent ?? ''
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return ''
    }
    const element = node as HTMLElement
    const tag = element.tagName.toLowerCase()
    if (tag === 'br') {
      return '\n'
    }
    if (tag === 'li') {
      return `\n- ${Array.from(element.childNodes).map(walk).join('')}`
    }
    if (tag === 'tr') {
      const cells = Array.from(element.children)
        .filter(
          (child) => child.tagName.toLowerCase() === 'td' || child.tagName.toLowerCase() === 'th'
        )
        .map((cell) => Array.from(cell.childNodes).map(walk).join('').replace(/\s+/g, ' ').trim())
      return `\n| ${cells.join(' | ')} |`
    }
    if (tag === 'table') {
      return `\n${Array.from(element.childNodes).map(walk).join('')}\n`
    }
    const content = Array.from(element.childNodes).map(walk).join('')
    if (blockElements.has(tag)) {
      const prefix = /^h[1-6]$/.test(tag) ? `\n${'#'.repeat(Number(tag[1]))} ` : '\n'
      return `${prefix}${content}\n`
    }
    return content
  }
  return normalizeInline(walk(parsed.body)).trim()
}

const parseDocx = async (bytes: Uint8Array, warnings: string[]): Promise<ParsedDocument> => {
  const arrayBuffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(arrayBuffer).set(bytes)
  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      includeDefaultStyleMap: true,
      ignoreEmptyParagraphs: true,
    }
  )
  for (const message of result.messages.slice(0, 10)) {
    warnings.push(message.message)
  }
  const text = htmlToText(result.value)
  if (!text) {
    throw new Error('DOCX 中没有可提取的文字')
  }
  return {
    text,
    format: 'docx',
    characters: text.length,
    warnings,
  }
}

const parseSpreadsheet = (
  bytes: Uint8Array,
  format: 'xlsx' | 'xls' | 'csv' | 'tsv',
  warnings: string[]
): ParsedDocument => {
  const workbook = XLSX.read(bytes, {
    type: 'array',
    cellDates: true,
    cellText: true,
    dense: false,
  })
  let text = ''
  let sheets = 0
  for (const name of workbook.SheetNames.slice(0, MAX_SHEETS)) {
    const sheet = workbook.Sheets[name]
    if (!sheet) {
      continue
    }
    sheets += 1
    text = appendLimited(text, `## 工作表：${name}\n\n`)
    const ref = sheet['!ref']
    if (!ref) {
      text = appendLimited(text, '[空工作表]\n\n')
      continue
    }
    const range = XLSX.utils.decode_range(ref)
    const endRow = Math.min(range.e.r, range.s.r + MAX_SHEET_ROWS - 1)
    const endColumn = Math.min(range.e.c, range.s.c + MAX_SHEET_COLUMNS - 1)
    const clipped = {
      ...sheet,
      '!ref': XLSX.utils.encode_range({
        s: range.s,
        e: { r: endRow, c: endColumn },
      }),
    }
    const csv = XLSX.utils.sheet_to_csv(clipped, { blankrows: false, FS: '\t' })
    text = appendLimited(text, `${csv.trim()}\n\n`)
    if (endRow < range.e.r || endColumn < range.e.c) {
      warnings.push(`工作表 ${name} 已截断为前 ${MAX_SHEET_ROWS} 行、${MAX_SHEET_COLUMNS} 列`)
    }
  }
  if (workbook.SheetNames.length > MAX_SHEETS) {
    warnings.push(`工作簿超过 ${MAX_SHEETS} 个工作表，仅提取前 ${MAX_SHEETS} 个`)
  }
  const normalized = text.trim()
  if (!normalized) {
    throw new Error('表格中没有可提取的数据')
  }
  return {
    text: normalized,
    format,
    characters: normalized.length,
    sheets,
    warnings,
  }
}

const numericSlideOrder = (left: string, right: string) => {
  const leftNumber = Number(/slide(\d+)\.xml$/.exec(left)?.[1] ?? 0)
  const rightNumber = Number(/slide(\d+)\.xml$/.exec(right)?.[1] ?? 0)
  return leftNumber - rightNumber
}

const parsePptx = async (bytes: Uint8Array, warnings: string[]): Promise<ParsedDocument> => {
  const zip = await JSZip.loadAsync(bytes)
  const slideFiles = Object.keys(zip.files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort(numericSlideOrder)
  if (slideFiles.length === 0) {
    throw new Error('PPTX 中没有找到幻灯片内容')
  }
  let text = ''
  let slides = 0
  for (const path of slideFiles.slice(0, MAX_SLIDES)) {
    const xml = await zip.file(path)?.async('string')
    if (!xml) {
      continue
    }
    const document = new DOMParser().parseFromString(xml, 'application/xml')
    if (document.querySelector('parsererror')) {
      warnings.push(`${path} 解析失败，已跳过`)
      continue
    }
    const paragraphs: string[] = []
    for (const paragraph of Array.from(document.getElementsByTagNameNS('*', 'p'))) {
      const value = Array.from(paragraph.getElementsByTagNameNS('*', 't'))
        .map((node) => node.textContent ?? '')
        .join('')
        .trim()
      if (value) {
        paragraphs.push(value)
      }
    }
    slides += 1
    text = appendLimited(text, `\n## 幻灯片 ${slides}\n\n${paragraphs.join('\n')}\n`)
  }
  if (slideFiles.length > MAX_SLIDES) {
    warnings.push(`PPTX 超过 ${MAX_SLIDES} 页，仅提取前 ${MAX_SLIDES} 页`)
  }
  if (!text.trim()) {
    throw new Error('PPTX 中没有可提取的文字')
  }
  return {
    text: text.trim(),
    format: 'pptx',
    characters: text.length,
    slides,
    warnings,
  }
}

const resolveZipPath = (baseFile: string, href: string) => {
  const cleanHref = decodeURIComponent(href.split('#')[0])
  const base = baseFile.split('/').slice(0, -1)
  const segments = [...base, ...cleanHref.split('/')]
  const output: string[] = []
  for (const segment of segments) {
    if (!segment || segment === '.') {
      continue
    }
    if (segment === '..') {
      output.pop()
    } else {
      output.push(segment)
    }
  }
  return output.join('/')
}

const parseEpub = async (bytes: Uint8Array, warnings: string[]): Promise<ParsedDocument> => {
  const zip = await JSZip.loadAsync(bytes)
  const container = await zip.file('META-INF/container.xml')?.async('string')
  if (!container) {
    throw new Error('EPUB 缺少 META-INF/container.xml')
  }
  const containerDocument = new DOMParser().parseFromString(container, 'application/xml')
  const rootfile = Array.from(containerDocument.getElementsByTagNameNS('*', 'rootfile'))[0]
  const opfPath = rootfile?.getAttribute('full-path')
  if (!opfPath) {
    throw new Error('EPUB 中未找到 OPF 包文件')
  }
  const opf = await zip.file(opfPath)?.async('string')
  if (!opf) {
    throw new Error('EPUB 的 OPF 包文件无法读取')
  }
  const opfDocument = new DOMParser().parseFromString(opf, 'application/xml')
  const manifest = new Map<string, string>()
  const navigationPaths = new Set<string>()
  for (const item of Array.from(opfDocument.getElementsByTagNameNS('*', 'item'))) {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    const mediaType = item.getAttribute('media-type') ?? ''
    const properties = item.getAttribute('properties') ?? ''
    if (id && href && /html|xhtml/.test(mediaType)) {
      const path = resolveZipPath(opfPath, href)
      manifest.set(id, path)
      if (properties.split(/\s+/).includes('nav')) {
        navigationPaths.add(path)
      }
    }
  }
  const ordered: string[] = []
  for (const itemref of Array.from(opfDocument.getElementsByTagNameNS('*', 'itemref'))) {
    const idref = itemref.getAttribute('idref')
    const path = idref ? manifest.get(idref) : undefined
    if (path && !navigationPaths.has(path) && !ordered.includes(path)) {
      ordered.push(path)
    }
  }
  if (ordered.length === 0) {
    ordered.push(...manifest.values())
  }
  let text = ''
  let chapters = 0
  for (const path of ordered.slice(0, MAX_EPUB_CHAPTERS)) {
    const html = await zip.file(path)?.async('string')
    if (!html) {
      warnings.push(`EPUB 章节缺失：${path}`)
      continue
    }
    const chapter = htmlToText(html)
    if (!chapter) {
      continue
    }
    chapters += 1
    text = appendLimited(text, `\n## 章节 ${chapters}\n\n${chapter}\n`)
  }
  if (ordered.length > MAX_EPUB_CHAPTERS) {
    warnings.push(`EPUB 超过 ${MAX_EPUB_CHAPTERS} 章，仅提取前 ${MAX_EPUB_CHAPTERS} 章`)
  }
  if (!text.trim()) {
    throw new Error('EPUB 中没有可提取的正文')
  }
  return {
    text: text.trim(),
    format: 'epub',
    characters: text.length,
    chapters,
    warnings,
  }
}

export const parseDocumentBytes = async (
  bytes: Uint8Array,
  format: DocumentFormat
): Promise<ParsedDocument> => {
  const warnings: string[] = []
  switch (format) {
    case 'docx':
      return parseDocx(bytes, warnings)
    case 'xlsx':
    case 'xls':
    case 'csv':
    case 'tsv':
      return parseSpreadsheet(bytes, format, warnings)
    case 'pptx':
      return parsePptx(bytes, warnings)
    case 'epub':
      return parseEpub(bytes, warnings)
    case 'txt':
    case 'md':
    case 'json':
    case 'xml':
    case 'tex': {
      const text = decodeUtf8(bytes).trim()
      if (!text) {
        throw new Error('文件中没有文字')
      }
      const clipped =
        textEncoder.encode(text).byteLength > MAX_EXTRACTED_TEXT_BYTES
          ? text.slice(0, Math.floor(MAX_EXTRACTED_TEXT_BYTES / 2))
          : text
      if (clipped !== text) {
        warnings.push('文本超过 2MB，已截断')
      }
      return { text: clipped, format, characters: clipped.length, warnings }
    }
    case 'html': {
      const text = htmlToText(decodeUtf8(bytes))
      if (!text) {
        throw new Error('HTML 中没有可提取的文字')
      }
      return { text, format, characters: text.length, warnings }
    }
    case 'pdf':
      throw new Error('PDF 需要先写入工作区后由 PDFBox 提取')
  }
}

export const parseDocumentFile = async (file: Blob, format: DocumentFormat) => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  return parseDocumentBytes(bytes, format)
}
