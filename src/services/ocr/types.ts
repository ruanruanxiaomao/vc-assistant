export const DEFAULT_OCR_LANGUAGES = ['eng', 'chi_sim'] as const

export const MAX_OCR_IMAGE_BYTES = 20 * 1024 * 1024

export type OcrSource = { base64: string; path?: never } | { path: string; base64?: never }

export type OcrPhase =
  | 'validating'
  | 'decoding'
  | 'preparing'
  | 'loading'
  | 'recognizing'
  | 'finalizing'
  | 'done'

export type OcrProgress = {
  callId: string
  /** Overall progress from 0 to 100. */
  progress: number
  phase: OcrPhase
}

export type OcrErrorEvent = {
  callId: string
  code: string
  message: string
}

export type OcrResult = {
  callId: string
  text: string
  /** Mean Tesseract confidence from 0 to 100. */
  confidence: number
  width: number
  height: number
  languages: string[]
  engine: string
  durationMs: number
}

export type OcrCallbacks = {
  onProgress?: (event: OcrProgress) => void
  onError?: (error: OcrError) => void
}

export class OcrError extends Error {
  readonly code: string

  constructor(message: string, code = 'OCR_FAILED') {
    super(message)
    this.name = 'OcrError'
    this.code = code
  }
}
