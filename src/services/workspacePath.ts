/**
 * 规范化工作区相对路径，并拒绝越界；用于所有 Agent 文件工具的授权判断。
 * UI 里显示的是原生绝对路径，模型可能原样贴回来，这里一并归一化成相对路径。
 */
export const normalizeWorkspacePath = (path: string) => {
  let normalized = path.replace(/\\/g, '/').replace(/^\/+/, '')
  // /data/user/0/<包名>/files/agent-workspace/xxx -> xxx
  const workspaceRoot = normalized.match(/(?:^|\/)files\/agent-workspace\/(.+)$/)
  if (workspaceRoot) {
    normalized = workspaceRoot[1] ?? ''
  } else {
    // UI 文案里常见的两种“工作区”前缀
    normalized = normalized.replace(/^(?:agent-workspace|workspace)\//, '')
  }
  const segments: string[] = []
  for (const segment of normalized.split('/')) {
    if (!segment || segment === '.') {
      continue
    }
    if (segment === '..') {
      if (segments.length === 0) {
        throw new Error('工作区路径越界')
      }
      segments.pop()
    } else {
      segments.push(segment)
    }
  }
  return segments.join('/')
}
