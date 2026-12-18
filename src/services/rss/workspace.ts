import { Capacitor, registerPlugin } from '@capacitor/core'
import { briefPathForDate } from './brief.js'

type RssWorkspacePlugin = {
  writeFile(options: { path: string; content: string }): Promise<{ path: string; size: number }>
  openFile(options: { path: string }): Promise<{ path: string; opened: boolean }>
}

const AgentTools = registerPlugin<RssWorkspacePlugin>('AgentTools')

const requireAgentTools = () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('工作区文件工具仅在 Android App 中可用；网页端可继续预览早报。')
  }
}

export const writeRssBriefFile = async (content: string, date: string) => {
  requireAgentTools()
  const path = briefPathForDate(date)
  await AgentTools.writeFile({ path, content })
  return path
}

export const openRssBriefFile = async (date: string) => {
  requireAgentTools()
  const path = briefPathForDate(date)
  const result = await AgentTools.openFile({ path })
  if (!result.opened) {
    throw new Error('系统未能打开早报文件，请先确认已写入工作区。')
  }
  return path
}
