export {
  describeOcrError,
  normalizeOcrLanguages,
  ocrAvailable,
  readImageAsBase64,
  recognizeImage,
} from './ocr.js'
export {
  ocrDocumentFolder,
  sanitizeOcrTitle,
  saveOcrDocument,
  suggestOcrTitle,
  type SavedOcrDocument,
} from './documents.js'
export {
  DEFAULT_OCR_LANGUAGES,
  MAX_OCR_IMAGE_BYTES,
  OcrError,
  type OcrCallbacks,
  type OcrErrorEvent,
  type OcrPhase,
  type OcrProgress,
  type OcrResult,
  type OcrSource,
} from './types.js'
