import type { FileEntry } from '../../services/agent/tools.js'
import type { ScheduledTask, TaskRepeat } from '../../services/tasks.js'
import type { SkillEntry, SkillImportResult } from '../../services/skills/types.js'

export type DeletionTarget =
  | { kind: 'file'; path: string; name: string; type: FileEntry['type']; scope?: 'workspace' | 'phone' }
  | { kind: 'workspace' }

export const deletionTitle = (target: DeletionTarget) => {
  if (target.kind === 'file' && target.scope === 'phone') {
    return '删除手机文件'
  }
  if (target.kind === 'workspace') {
    return '清空知识库'
  }
  if (target.path === 'system-files') {
    return '清空授权文件'
  }
  if (target.path === 'phone-files') {
    return '清空手机导入'
  }
  if (target.path.startsWith('system-files/')) {
    return '移除授权文件'
  }
  if (target.path.startsWith('phone-files/')) {
    return '删除手机导入副本'
  }
  return '删除文件'
}

export const deletionDescription = (target: DeletionTarget) => {
  if (target.kind === 'file' && target.scope === 'phone') {
    return `确定删除手机存储中的“${target.name}”吗？文件会移入应用回收站，可在手机文件管理中撤销或恢复。`
  }
  if (target.kind === 'workspace') {
    return '确定清空知识库吗？所有资料与文件、工作分组、授权文件副本和手机导入副本都会被清空，且无法恢复。定时任务不会被删除。'
  }
  if (target.path === 'system-files') {
    return '确定清空所有授权文件吗？原始文件、提取文本和授权记录会一起删除，AI 将无法再读取。'
  }
  if (target.path.startsWith('system-files/')) {
    return `“${target.name}”属于授权目录，删除时会同步移除授权记录和提取文本，AI 将无法再读取。`
  }
  if (target.path === 'phone-files') {
    return '确定清空手机导入目录吗？已复制到知识库的文件会被删除；手机里的原文件和文件夹授权保持不变。'
  }
  if (target.path.startsWith('phone-files/')) {
    return `“${target.name}”是手机文件在知识库中的应用内副本，删除不会影响手机里的原文件。`
  }
  return `确定删除“${target.name}”吗？${target.type === 'directory' ? '文件夹内的全部内容也会删除，' : ''}且无法恢复。`
}

export type SkillAction = 'github' | 'zip' | 'workspace' | 'manual' | 'toggle' | 'view' | 'delete'

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
export const workspaceErrorText = (error: unknown) => {
  const message = errorText(error)
  return message.includes('NO_APP_TO_OPEN_FILE') ? '没有找到可以打开此文件的应用' : message
}
export const schedulerErrorText = (error: unknown) => {
  const message = errorText(error)
  if (message.includes('EXACT_ALARM_PERMISSION_REQUIRED')) {
    return '请先允许本应用使用精确闹钟'
  }
  if (message.includes('TRIGGER_TIME_PAST')) {
    return '任务时间已经过去，请选择未来的时间'
  }
  return message
}
export const formatFileSize = (size: number) =>
  size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`

// 仅对常见文本和图片保留原预览逻辑；办公文档、压缩包等二进制文件交给系统应用打开。
const textPreviewExtensions = new Set(
  [
    'txt',
    'md',
    'markdown',
    'csv',
    'tsv',
    'log',
    'json',
    'jsonl',
    'xml',
    'yaml',
    'yml',
    'toml',
    'ini',
    'conf',
    'properties',
    'env',
    'html',
    'htm',
    'css',
    'scss',
    'sass',
    'less',
    'js',
    'jsx',
    'ts',
    'tsx',
    'vue',
    'svelte',
    'py',
    'java',
    'kt',
    'kts',
    'go',
    'rs',
    'rb',
    'php',
    'c',
    'h',
    'cc',
    'cpp',
    'cxx',
    'hpp',
    'cs',
    'swift',
    'scala',
    'sh',
    'bash',
    'zsh',
    'bat',
    'cmd',
    'ps1',
    'sql',
    'r',
    'lua',
    'dart',
    'ex',
    'exs',
    'erl',
    'hrl',
    'clj',
    'cljs',
    'hs',
    'ml',
    'mli',
    'fs',
    'fsx',
    'vb',
    'asm',
    'tex',
    'diff',
    'patch',
    'gitignore',
    'gitattributes',
    'editorconfig',
  ]
    .join(' ')
    .split(' ')
)
const imagePreviewExtensions = new Set(
  [
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'bmp',
    'ico',
    'tif',
    'tiff',
    'avif',
    'apng',
    'svg',
    'svgz',
    'heic',
    'heif',
    'jfif',
  ]
    .join(' ')
    .split(' ')
)
export const canPreviewWorkspaceFile = (entry: FileEntry) => {
  const name = entry.name.toLowerCase()
  const dot = name.lastIndexOf('.')
  const extension = dot > 0 ? name.slice(dot + 1) : ''
  return !extension || textPreviewExtensions.has(extension) || imagePreviewExtensions.has(extension)
}

export const workspacePageStyle = { height: 'auto' } as const
export const workspacePanelStyle = { height: 'auto', overflow: 'visible' } as const
export const workspaceTabsStyle = { position: 'sticky', top: 0, zIndex: 5 } as const

const repeatLabel: Record<TaskRepeat, string> = {
  once: '单次',
  daily: '每天',
  weekdays: '工作日',
}
export const taskScheduleLabel = (task: ScheduledTask) =>
  task.repeat === 'once' ? `${task.date} ${task.time}` : `${repeatLabel[task.repeat]} ${task.time}`
export const skillSourceLabels: Record<SkillEntry['source'], string> = {
  github: 'GitHub',
  zip: '本地 ZIP',
  manual: '手动创建',
  agent: 'Agent',
  workspace: '工作区',
  builtin: '内置技能',
}
export const skillImportSummary = (result: SkillImportResult) => {
  const parts: string[] = []
  if (result.imported.length > 0) {
    parts.push(`已导入：${result.imported.join('、')}`)
  } else {
    parts.push('未导入技能')
  }
  if (result.skipped.length > 0) {
    parts.push(`已跳过同名技能：${result.skipped.join('、')}`)
  }
  if (result.warnings.length > 0) {
    const details = result.warnings.slice(0, 2).join('；')
    const suffix = result.warnings.length > 2 ? `等 ${result.warnings.length} 条` : ''
    parts.push(`警告：${details}${suffix}`)
  }
  return parts.join('；')
}
