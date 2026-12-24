export type DocumentFormat =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'xls'
  | 'pptx'
  | 'epub'
  | 'csv'
  | 'tsv'
  | 'txt'
  | 'md'
  | 'html'
  | 'json'
  | 'xml'
  | 'tex'

export type ParsedDocument = {
  text: string
  format: DocumentFormat
  characters: number
  pages?: number
  slides?: number
  sheets?: number
  chapters?: number
  warnings: string[]
}

export type DocumentSlide = {
  title: string
  bullets: string[]
}

export type DocumentSheet = {
  name: string
  rows: string[][]
}

export type DocumentGenerationInput = {
  format: DocumentFormat
  path: string
  title: string
  content?: string
  author?: string
  /** academic：宋体/黑体、A4、1.5 倍行距与三线表；默认保持通用文档样式。 */
  style?: 'default' | 'academic'
  slides?: DocumentSlide[]
  sheets?: DocumentSheet[]
}

export type DocumentGenerationResult = {
  path: string
  format: DocumentFormat
  size: number
  mimeType: string
  pages?: number
  slides?: number
  sheets?: number
  chapters?: number
}

export const MAX_EXTRACTED_TEXT_BYTES = 2 * 1024 * 1024
export const MAX_GENERATED_CONTENT_BYTES = 1024 * 1024

const FORMAT_BY_EXTENSION: Record<string, DocumentFormat> = {
  pdf: 'pdf',
  docx: 'docx',
  xlsx: 'xlsx',
  xls: 'xls',
  pptx: 'pptx',
  epub: 'epub',
  csv: 'csv',
  tsv: 'tsv',
  txt: 'txt',
  md: 'md',
  markdown: 'md',
  html: 'html',
  htm: 'html',
  json: 'json',
  xml: 'xml',
  tex: 'tex',
}

export const documentFormatFromName = (name: string): DocumentFormat | null => {
  const ext = name.split('.').at(-1)?.toLowerCase() ?? ''
  return FORMAT_BY_EXTENSION[ext] ?? null
}

export const isBinaryDocumentFormat = (format: DocumentFormat) =>
  format === 'pdf' ||
  format === 'docx' ||
  format === 'xlsx' ||
  format === 'xls' ||
  format === 'pptx' ||
  format === 'epub'

