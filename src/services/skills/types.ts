export type SkillSource = 'github' | 'zip' | 'manual' | 'agent' | 'workspace' | 'builtin'

export type SkillEntry = {
  name: string
  description: string
  instructions: string
  path: string
  source: SkillSource
  sourceUrl?: string
  installedAt: number
  enabled: boolean
  /** 内置常驻技能：启用后完整指令直接进入上下文，无需在对话里勾选引用（考研引擎仍按需读取） */
  autoload?: boolean
  fileCount: number
}

export type SkillImportResult = {
  imported: string[]
  skipped: string[]
  warnings: string[]
}
