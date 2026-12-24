import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'
import PptxGenJSImport from 'pptxgenjs'
import * as XLSX from 'xlsx'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { buildEpub } from './epub.js'
import { renderAcademicLatex } from './latex.js'
import {
  MAX_GENERATED_CONTENT_BYTES,
  type DocumentFormat,
  type DocumentGenerationInput,
  type DocumentGenerationResult,
  type DocumentSheet,
  type DocumentSlide,
} from './types.js'

type AgentToolsPlugin = {
  writeFileBase64(options: {
    path: string
    base64: string
    maxBytes?: number
  }): Promise<{ path: string; size: number; mimeType: string }>
  generatePdf(options: {
    path: string
    title: string
    content: string
  }): Promise<{ path: string; size: number; pages: number; mimeType: string }>
}

type PptxText = string | Array<{ text: string; options: Record<string, unknown> }>
type PptxSlide = {
  background: unknown
  addText(text: PptxText, options: Record<string, unknown>): void
}
type PptxPresentation = {
  layout: string
  author: string
  title: string
  addSlide(): PptxSlide
  write(options: { outputType: 'arraybuffer' }): Promise<unknown>
}
const PptxGenJS = PptxGenJSImport as unknown as new () => PptxPresentation
const AgentTools = registerPlugin<AgentToolsPlugin>('AgentTools')
const textEncoder = new TextEncoder()
const MAX_SHEETS = 20
const MAX_ROWS_PER_SHEET = 5000
const MAX_COLUMNS_PER_SHEET = 200
const MAX_SLIDES = 100

const mimeTypes: Record<DocumentFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  epub: 'application/epub+zip',
  csv: 'text/csv;charset=utf-8',
  tsv: 'text/tab-separated-values;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  md: 'text/markdown;charset=utf-8',
  html: 'text/html;charset=utf-8',
  json: 'application/json;charset=utf-8',
  xml: 'application/xml;charset=utf-8',
  tex: 'application/x-tex;charset=utf-8',
}

const extensionByFormat: Partial<Record<DocumentFormat, string[]>> = {
  pdf: ['.pdf'],
  docx: ['.docx'],
  xlsx: ['.xlsx'],
  pptx: ['.pptx'],
  epub: ['.epub'],
  csv: ['.csv'],
  txt: ['.txt'],
  md: ['.md', '.markdown'],
  html: ['.html', '.htm'],
  json: ['.json'],
  tex: ['.tex'],
}

const assertCapacitor = () => {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('文档生成仅在 Android App 中可用')
  }
}

const bytesToBase64 = (bytes: Uint8Array) => {
  const chunks: string[] = []
  const chunkSize = 3 * 0x4000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))))
  }
  return chunks.join('')
}

const validateInput = (input: DocumentGenerationInput) => {
  if (!input.path.trim() || !input.title.trim()) {
    throw new Error('文档路径和标题不能为空')
  }
  const expected = extensionByFormat[input.format]
  if (!expected) {
    throw new Error(`暂不支持生成 ${input.format} 文件`)
  }
  const lower = input.path.toLowerCase()
  if (!expected.some((extension) => lower.endsWith(extension))) {
    throw new Error(`输出路径必须以 ${expected.join(' 或 ')} 结尾`)
  }
  const contentSize = textEncoder.encode(input.content ?? '').byteLength
  const structuredSize = textEncoder.encode(
    JSON.stringify({
      slides: input.slides ?? [],
      sheets: input.sheets ?? [],
    })
  ).byteLength
  if (contentSize + structuredSize > MAX_GENERATED_CONTENT_BYTES) {
    throw new Error('生成内容不能超过 1MB')
  }
  if (input.title.length > 200) {
    throw new Error('标题不能超过 200 字')
  }
}

const markdownBlocks = (content: string) =>
  content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line, index, lines) => line.length > 0 || (index > 0 && lines[index - 1].length > 0))

const academicRuns = (text: string, font: string, size: number, bold = false): TextRun[] =>
  text
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g)
    .filter(Boolean)
    .map((part) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return new TextRun({ text: part.slice(2, -2), font, size, bold: true })
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return new TextRun({ text: part.slice(1, -1), font, size, italics: true, bold })
      }
      return new TextRun({ text: part, font, size, bold })
    })

const splitMarkdownTableRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim().replaceAll('**', ''))

const isMarkdownTableSeparator = (line: string): boolean =>
  /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)

const createAcademicTable = (rows: string[][]): Table => {
  const columns = Math.max(...rows.map((row) => row.length), 1)
  const line = (size: number) => ({ style: BorderStyle.SINGLE, size, color: '000000' })
  const none = { style: BorderStyle.NIL }
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: none,
      bottom: none,
      left: none,
      right: none,
      insideHorizontal: none,
      insideVertical: none,
    },
    rows: rows.map(
      (row, rowIndex) =>
        new TableRow({
          tableHeader: rowIndex === 0,
          children: Array.from(
            { length: columns },
            (_, columnIndex) =>
              new TableCell({
                width: { size: Math.floor(100 / columns), type: WidthType.PERCENTAGE },
                borders: {
                  top: rowIndex === 0 ? line(8) : none,
                  bottom: rowIndex === 0 || rowIndex === rows.length - 1 ? line(rowIndex === 0 ? 4 : 8) : none,
                  left: none,
                  right: none,
                },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.LEFT,
                    spacing: { before: 60, after: 60, line: 300 },
                    children: academicRuns(
                      row[columnIndex] ?? '',
                      rowIndex === 0 ? 'SimHei' : 'SimSun',
                      21,
                      rowIndex === 0
                    ),
                  }),
                ],
              })
          ),
        })
    ),
  })
}

export const createAcademicDocx = async (input: DocumentGenerationInput) => {
  const bodyFont = 'SimSun'
  const headingFont = 'SimHei'
  const headingLevels = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ]
  const headingSizes = [32, 30, 28, 26, 24, 24]
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 180, line: 360 },
      children: academicRuns(input.title, headingFont, 32, true),
    }),
  ]
  if (input.author?.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240, line: 360 },
        children: [new TextRun({ text: input.author.trim(), font: bodyFont, size: 24 })],
      })
    )
  }
  const lines = (input.content ?? '').replace(/\r\n?/g, '\n').split('\n')
  let paragraph: string[] = []
  const flushParagraph = () => {
    if (paragraph.length === 0) {
      return
    }
    children.push(
      new Paragraph({
        spacing: { after: 120, line: 360 },
        children: academicRuns(paragraph.join(' '), bodyFont, 24),
      })
    )
    paragraph = []
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trimEnd()
    if (/^\s*```/.test(line)) {
      flushParagraph()
      index += 1
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        children.push(
          new Paragraph({
            spacing: { after: 40, line: 280 },
            children: [
              new TextRun({ text: lines[index].trimEnd() || ' ', font: 'Consolas', size: 20 }),
            ],
          })
        )
        index += 1
      }
      continue
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading) {
      flushParagraph()
      const level = heading[1].length - 1
      children.push(
        new Paragraph({
          heading: headingLevels[level],
          spacing: { before: 240, after: 120, line: 360 },
          children: academicRuns(heading[2], headingFont, headingSizes[level], true),
        })
      )
      continue
    }
    if (
      line.trim().startsWith('|') &&
      index + 1 < lines.length &&
      isMarkdownTableSeparator(lines[index + 1])
    ) {
      flushParagraph()
      const rows = [splitMarkdownTableRow(line)]
      index += 2
      while (index < lines.length && lines[index].trim().startsWith('|')) {
        rows.push(splitMarkdownTableRow(lines[index]))
        index += 1
      }
      index -= 1
      children.push(createAcademicTable(rows))
      continue
    }
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line)
    if (bullet) {
      flushParagraph()
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 60, line: 360 },
          children: academicRuns(bullet[1], bodyFont, 24),
        })
      )
      continue
    }
    const numbered = /^\s*(\d+)[.)]\s+(.+)$/.exec(line)
    if (numbered) {
      flushParagraph()
      children.push(
        new Paragraph({
          spacing: { after: 60, line: 360 },
          children: academicRuns(`${numbered[1]}. ${numbered[2]}`, bodyFont, 24),
        })
      )
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    paragraph.push(line.trim())
  }
  flushParagraph()

  const document = new Document({
    creator: input.author?.trim() || 'VC-assistant',
    title: input.title,
    description: input.content?.slice(0, 500),
    styles: {
      default: {
        document: {
          run: { font: bodyFont, size: 24 },
          paragraph: { spacing: { line: 360, after: 120 } },
        },
        heading1: { run: { font: headingFont, size: 32, bold: true } },
        heading2: { run: { font: headingFont, size: 30, bold: true } },
        heading3: { run: { font: headingFont, size: 28, bold: true } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        children,
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(document))
}

const createDocx = async (input: DocumentGenerationInput) => {
  if (input.style === 'academic') {
    return createAcademicDocx(input)
  }
  const children: Paragraph[] = [
    new Paragraph({
      text: input.title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 240 },
    }),
  ]
  for (const line of markdownBlocks(input.content ?? '')) {
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading) {
      const levels = [
        HeadingLevel.HEADING_1,
        HeadingLevel.HEADING_2,
        HeadingLevel.HEADING_3,
        HeadingLevel.HEADING_4,
        HeadingLevel.HEADING_5,
        HeadingLevel.HEADING_6,
      ]
      children.push(
        new Paragraph({
          text: heading[2],
          heading: levels[heading[1].length - 1],
          spacing: { before: 180, after: 80 },
        })
      )
      continue
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line)
    if (bullet) {
      children.push(new Paragraph({ text: bullet[1], bullet: { level: 0 } }))
      continue
    }
    if (!line.trim()) {
      children.push(new Paragraph({ text: '' }))
      continue
    }
    children.push(
      new Paragraph({
        children: [new TextRun({ text: line, size: 22, font: 'Microsoft YaHei' })],
        spacing: { after: 100, line: 360 },
      })
    )
  }
  const document = new Document({
    creator: 'VC-assistant',
    title: input.title,
    description: input.content?.slice(0, 500),
    styles: {
      default: {
        document: {
          run: { font: 'Microsoft YaHei', size: 22 },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1000, right: 1000, bottom: 1000, left: 1000 },
          },
        },
        children,
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(document))
}

const normalizedSheets = (input: DocumentGenerationInput): DocumentSheet[] => {
  if (input.sheets?.length) {
    return input.sheets.slice(0, MAX_SHEETS).map((sheet, index) => ({
      name: (sheet.name || `Sheet${index + 1}`).slice(0, 31),
      rows: sheet.rows
        .slice(0, MAX_ROWS_PER_SHEET)
        .map((row) => row.slice(0, MAX_COLUMNS_PER_SHEET)),
    }))
  }
  const tableLines = (input.content ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && line.endsWith('|'))
  if (tableLines.length > 0) {
    const rows = tableLines
      .map((line) =>
        line
          .slice(1, -1)
          .split('|')
          .map((cell) => cell.trim())
      )
      .filter((row) => !row.every((cell) => /^:?-{3,}:?$/.test(cell)))
    return [{ name: input.title.slice(0, 31) || 'Sheet1', rows }]
  }
  const rows = (input.content ?? '')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => [line])
  return [{ name: input.title.slice(0, 31) || 'Sheet1', rows }]
}

const createXlsx = (input: DocumentGenerationInput) => {
  const sheets = normalizedSheets(input)
  if (sheets.every((sheet) => sheet.rows.length === 0)) {
    throw new Error('表格内容不能为空')
  }
  const workbook = XLSX.utils.book_new()
  const usedNames = new Set<string>()
  for (let index = 0; index < sheets.length; index += 1) {
    let name = sheets[index].name.replace(/[\\/?*[\]:]/g, '_') || `Sheet${index + 1}`
    let suffix = 1
    while (usedNames.has(name)) {
      name = `${name.slice(0, 28)}_${suffix++}`
    }
    usedNames.add(name)
    const sheet = XLSX.utils.aoa_to_sheet(sheets[index].rows)
    sheet['!cols'] = Array.from(
      {
        length: Math.min(
          MAX_COLUMNS_PER_SHEET,
          Math.max(...sheets[index].rows.map((row) => row.length), 1)
        ),
      },
      (_, column) => ({
        wch: Math.min(
          48,
          Math.max(12, ...sheets[index].rows.map((row) => String(row[column] ?? '').length + 2))
        ),
      })
    )
    XLSX.utils.book_append_sheet(workbook, sheet, name)
  }
  const data = XLSX.write(workbook, { type: 'array', bookType: 'xlsx', compression: true })
  return new Uint8Array(data as ArrayBuffer)
}

const normalizedSlides = (input: DocumentGenerationInput): DocumentSlide[] => {
  if (input.slides?.length) {
    return input.slides.slice(0, MAX_SLIDES)
  }
  const blocks = (input.content ?? '')
    .split(/\n\s*---+\s*\n|\n(?=#\s+)/)
    .map((block) => block.trim())
    .filter(Boolean)
  return (blocks.length ? blocks : [input.title]).slice(0, MAX_SLIDES).map((block, index) => {
    const lines = block.split(/\r?\n/).filter((line) => line.trim())
    const heading = /^#\s+(.+)$/.exec(lines[0] ?? '')
    const title = heading
      ? heading[1]
      : index === 0
        ? input.title
        : lines[0] || `第 ${index + 1} 部分`
    const bullets = (heading ? lines.slice(1) : lines.slice(1)).map((line) =>
      line.replace(/^[-*]\s+/, '').trim()
    )
    return { title: title.slice(0, 120), bullets: bullets.filter(Boolean).slice(0, 16) }
  })
}

const createPptx = async (input: DocumentGenerationInput) => {
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_WIDE'
  pptx.author = input.author || 'VC-assistant'
  pptx.title = input.title
  const cover = pptx.addSlide()
  cover.background = { color: 'F7F4EE' }
  cover.addText(input.title, {
    x: 0.8,
    y: 2.3,
    w: 11.6,
    h: 1.4,
    fontSize: 30,
    bold: true,
    color: '292521',
    fontFace: 'Microsoft YaHei',
  })
  cover.addText(new Date().toLocaleDateString('zh-CN'), {
    x: 0.8,
    y: 4,
    w: 5,
    h: 0.5,
    fontSize: 14,
    color: '6B6258',
    fontFace: 'Microsoft YaHei',
  })
  for (const slideData of normalizedSlides(input)) {
    const slide = pptx.addSlide()
    slide.addText(slideData.title, {
      x: 0.6,
      y: 0.45,
      w: 12.1,
      h: 0.9,
      fontSize: 25,
      bold: true,
      color: '292521',
      fontFace: 'Microsoft YaHei',
    })
    if (slideData.bullets.length > 0) {
      slide.addText(
        slideData.bullets.map((text) => ({
          text,
          options: { bullet: true, breakLine: true },
        })),
        {
          x: 0.8,
          y: 1.55,
          w: 11.6,
          h: 5.4,
          fontSize: 18,
          color: '3D352E',
          fontFace: 'Microsoft YaHei',
          valign: 'top',
          margin: 0.08,
          breakLine: true,
        }
      )
    }
  }
  const data = await pptx.write({ outputType: 'arraybuffer' })
  if (typeof data === 'string') {
    throw new Error('PPTX 生成结果格式无效')
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data)
  }
  if (data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer())
  }
  return new Uint8Array(data as Uint8Array)
}

const writeBinary = async (
  input: DocumentGenerationInput,
  bytes: Uint8Array,
  extra: Partial<DocumentGenerationResult> = {}
): Promise<DocumentGenerationResult> => {
  assertCapacitor()
  const result = await AgentTools.writeFileBase64({
    path: input.path,
    base64: bytesToBase64(bytes),
    maxBytes: 32 * 1024 * 1024,
  })
  return {
    path: result.path,
    format: input.format,
    size: result.size,
    mimeType: result.mimeType || mimeTypes[input.format],
    ...extra,
  }
}

export const generateDocument = async (
  input: DocumentGenerationInput
): Promise<DocumentGenerationResult> => {
  validateInput(input)
  if (input.format === 'pdf') {
    assertCapacitor()
    const result = await AgentTools.generatePdf({
      path: input.path,
      title: input.title,
      content: input.content ?? '',
    })
    return {
      path: result.path,
      format: 'pdf',
      size: result.size,
      mimeType: 'application/pdf',
      pages: result.pages,
    }
  }
  if (input.format === 'docx') {
    return writeBinary(input, await createDocx(input))
  }
  if (input.format === 'tex') {
    const content = input.content ?? ''
    if (!content.trim()) {
      throw new Error('生成内容不能为空')
    }
    return writeBinary(
      input,
      textEncoder.encode(
        renderAcademicLatex({
          title: input.title,
          author: input.author,
          content,
        })
      )
    )
  }
  if (input.format === 'xlsx') {
    const sheets = normalizedSheets(input).length
    return writeBinary(input, createXlsx(input), { sheets })
  }
  if (input.format === 'pptx') {
    const slideCount = normalizedSlides(input).length + 1
    return writeBinary(input, await createPptx(input), { slides: slideCount })
  }
  if (input.format === 'epub') {
    const { bytes, chapters } = await buildEpub(input)
    return writeBinary(input, bytes, { chapters })
  }
  if (['csv', 'txt', 'md', 'html', 'json'].includes(input.format)) {
    const content = input.content ?? ''
    if (!content.trim()) {
      throw new Error('生成内容不能为空')
    }
    return writeBinary(input, textEncoder.encode(content))
  }
  throw new Error(`暂不支持生成 ${input.format} 文件`)
}
