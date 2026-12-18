export type AuthorizedFile = {
  id: string
  name: string
  size: number
  mimeType: string
  path: string
  importedAt: number
  characters: number
  /** 旧记录没有 kind，按 UTF-8 文本处理。 */
  kind?: 'text' | 'pdf' | 'docx' | 'xlsx' | 'xls' | 'pptx' | 'epub'
  /** 本地提取文本路径；原始文档始终保存在 path。 */
  textPath?: string
  pages?: number
  slides?: number
  sheets?: number
  chapters?: number
  textSize?: number
}

export type PhoneFolder = {
  uri: string
  name: string
}

export type PhoneFileEntry = {
  uri: string
  name: string
  mimeType: string
  size: number
  relativePath: string
  modifiedAt: number
  depth: number
  virtual: boolean
}

export type PhoneScanResult = {
  folder: PhoneFolder
  entries: PhoneFileEntry[]
  truncated: boolean
  limitReason: 'depth' | 'entries' | 'time' | null
  durationMs: number
  scannedAt: number
}

export type ImportedPhoneFile = {
  path: string
  name: string
  size: number
  mimeType: string
  importedAt: number
}

export type DeviceStatus = {
  manufacturer: string
  model: string
  androidVersion: string
  sdkInt: number
  totalMemoryBytes: number
  availableMemoryBytes: number
  totalStorageBytes: number
  availableStorageBytes: number
  batteryLevel: number | null
  batteryCharging: boolean | null
  networkType: string
  updatedAt: number
  localTime?: string
  weekday?: string
  timeZone?: string
}

export type InstalledApp = {
  packageName: string
  label: string
  versionName: string | null
  isSystemApp: boolean
  installedAt: number | null
  launchable: boolean
}
