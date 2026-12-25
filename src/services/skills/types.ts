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
  /** 预留：启用后完整指令直接进入上下文；当前内置技能均按需 read_skill 加载。 */
  autoload?: boolean
  fileCount: number
}

export type SkillImportResult = {
  imported: string[]
  skipped: string[]
  warnings: string[]
}
