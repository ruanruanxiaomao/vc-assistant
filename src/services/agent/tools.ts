import { spotlightUntrusted } from '../security/untrusted.js'
import { useSettings } from '../settings.js'
import { throwIfAborted } from '../../utils/abort.js'
import { normalizeTodos } from './todo.js'
import { prepareToolArguments } from './toolArgs.js'
import { callMcpTool, findMcpToolRef } from '../mcp/client.js'
import { consumeStopRequest, SensitiveBlockedError } from '../systemAccess/automation.js'
import { recordAutomationAudit } from '../systemAccess/automationAudit.js'
import { showToast } from '../../components/base/toastState.js'
import { type AgentToolContext, type ToolExecution } from './toolRuntime.js'
import {
  capabilityDeniedMessage,
  isToolAllowedByCapability,
} from './toolPermissions.js'
import { runStudyWebTools } from './toolHandlers/studyWebTools.js'
import { runBrowserTools } from './toolHandlers/browserTools.js'
import { runDeviceTools } from './toolHandlers/deviceTools.js'
import { runPhoneTools } from './toolHandlers/phoneTools.js'
import { runAutomationTools } from './toolHandlers/automationTools.js'
import { runKyTools } from './toolHandlers/kyTools.js'
import { runWorkspaceTools } from './toolHandlers/workspaceTools.js'
import { runScheduleMemorySkillTools } from './toolHandlers/scheduleMemorySkillTools.js'

export type { FileEntry } from './agentToolsPlugin.js'
export type { AgentToolContext } from './toolRuntime.js'
export { getAgentTools } from './toolCatalog.js'
export { readUrl } from './pageReader.js'
export {
  deleteWorkspace,
  deleteWorkspaceFile,
  getWorkspacePath,
  listWorkspaceFiles,
  openWorkspaceFile,
  readWorkspaceFile,
  revertFileChange,
  writeWorkspaceFile,
} from './toolRuntime.js'

const handlers = [
  runStudyWebTools,
  runBrowserTools,
  runDeviceTools,
  runPhoneTools,
  runAutomationTools,
  runKyTools,
  runWorkspaceTools,
  runScheduleMemorySkillTools,
]

const summarizeToolApproval = (name: string, rawArguments: string) => {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawArguments || '{}') as unknown
  } catch {
    parsed = null
  }
  let target = `工具 ${name}`
  let preview = rawArguments.trim()
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>
    const candidate = record.path ?? record.url ?? record.title ?? record.id
    if (typeof candidate === 'string' && candidate.trim()) {
      target = `${name} · ${candidate.trim().slice(0, 200)}`
    }
    try {
      preview = JSON.stringify(parsed, null, 2)
    } catch {
      // 保留原始参数预览
    }
  }
  if (preview.length > 2000) {
    preview = `${preview.slice(0, 2000)}…`
  }
  return {
    path: target,
    kind: 'update' as const,
    diff: `按单工具策略执行 ${name}：\n${preview || '{}'}`,
  }
}

export const executeAgentTool = async (
  name: string,
  rawArguments: string,
  context: AgentToolContext,
  signal: AbortSignal
): Promise<string> => {
  throwIfAborted(signal)
  if (context.allowedToolNames && !context.allowedToolNames.has(name)) {
    throw new Error(`当前模式不允许调用工具：${name}`)
  }
  const permissionSettings = useSettings.getState()
  if (!isToolAllowedByCapability(name, permissionSettings.capabilityProfile)) {
    throw new Error(capabilityDeniedMessage(name, permissionSettings.capabilityProfile))
  }
  const policy = permissionSettings.toolPolicyOverrides[name]
  if (policy === 'deny') {
    throw new Error(`工具「${name}」已被单工具策略禁止`)
  }
  const autoApprove = async () => true
  let effectiveContext = context
  if (policy === 'ask') {
    const approver =
      context.confirmSensitiveAction ?? context.approveChange ?? context.approveCreate
    if (!approver) {
      throw new Error(`工具「${name}」要求每次确认，但当前对话不支持确认弹窗`)
    }
    const approved = await approver(summarizeToolApproval(name, rawArguments))
    if (!approved) {
      throw new Error(`用户拒绝执行工具「${name}」`)
    }
    effectiveContext = {
      ...context,
      approveChange: autoApprove,
      approveCreate: autoApprove,
      confirmSensitiveAction: autoApprove,
    }
  } else if (policy === 'auto') {
    // auto 只跳过单次确认；能力档位、原生白名单与敏感界面拦截仍在各自层执行。
    effectiveContext = {
      ...context,
      approveChange: autoApprove,
      approveCreate: autoApprove,
      confirmSensitiveAction: autoApprove,
    }
  }
  if (name === 'update_todo') {
    let parsed: unknown
    try {
      parsed = JSON.parse(rawArguments || '{}')
    } catch {
      throw new Error('Tool arguments are not valid JSON')
    }
    const record = typeof parsed === 'object' && parsed ? (parsed as { todos?: unknown }) : {}
    const todos = normalizeTodos(record.todos)
    if (todos.length === 0) {
      throw new Error('任务清单为空，请至少提供一个步骤')
    }
    effectiveContext.onTodos?.(todos)
    return JSON.stringify({
      updated: todos.length,
      completed: todos.filter((todo) => todo.done).length,
      total: todos.length,
    })
  }
  // MCP 动态工具：参数保持结构化 JSON 直传（不走字符串化校验层）；非只读工具先经用户确认。
  if (name.startsWith('mcp_')) {
    let mcpArgs: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(rawArguments || '{}')
      mcpArgs =
        typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
    } catch {
      throw new Error('工具参数不是合法 JSON，请只输出一个 JSON 对象。')
    }
    const ref = await findMcpToolRef(name)
    if (!ref) {
      throw new Error(`未找到 MCP 工具 ${name}（服务器可能未启用或不可达）`)
    }
    if (!ref.tool.annotations?.readOnlyHint && effectiveContext.approveChange) {
      const approved = await effectiveContext.approveChange({
        path: `MCP 工具 ${name}`,
        kind: 'update',
        diff: JSON.stringify(mcpArgs, null, 2).slice(0, 4000),
      })
      if (!approved) {
        throw new Error('用户拒绝执行该 MCP 工具调用')
      }
    }
    throwIfAborted(signal)
    // MCP 工具结果是不可信内容（第三方服务器/网络数据），按 Spotlighting 隔离后再进上下文，
    // 避免其中的注入话术被当成指令执行。
    const mcpText = await callMcpTool(name, mcpArgs)
    return spotlightUntrusted(mcpText, `mcp:${ref.server.name}/${ref.tool.name}`, 12_000) || mcpText
  }
  let args: Record<string, string> = {}
  let rawArgs: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(rawArguments || '{}') as Record<string, unknown>
    rawArgs = parsed
    const stringArgs = prepareToolArguments(name, parsed)
    // 模型省略可选参数时这里返回 ''，避免 `args.offset.trim()` 之类直接抛
    // "Cannot read properties of undefined"。可选参数本来就允许不传。
    args = new Proxy(stringArgs, {
      get: (target, key, receiver) =>
        typeof key === 'string' && !(key in target) ? '' : Reflect.get(target, key, receiver),
    })
  } catch (error) {
    if (error instanceof Error && error.message.includes('JSON')) {
      throw new Error('工具参数不是合法 JSON，请只输出一个 JSON 对象。')
    }
    throw error
  }

  /** 工作区常规写入/删除确认（受“写入/删除工作区文件前先确认”设置控制）。 */
  const approveWorkspaceChange = async (
    path: string,
    kind: 'create' | 'update' | 'delete',
    diff: string,
    rejectedMessage: string
  ) => {
    if (!effectiveContext.approveChange) {
      return
    }
    const approved = await effectiveContext.approveChange({ path, kind, diff })
    if (!approved) {
      throw new Error(rejectedMessage)
    }
  }

  /** 手机写删/Shell 等敏感操作始终需要用户确认，不随工作区确认开关关闭。 */
  const approvePhoneChange = async (
    path: string,
    kind: 'create' | 'update' | 'delete',
    diff: string,
    rejectedMessage: string
  ) => {
    const approver = effectiveContext.confirmSensitiveAction ?? effectiveContext.approveChange
    if (!approver) {
      throw new Error('当前模式不支持用户确认，无法执行该敏感操作')
    }
    const approved = await approver({ path, kind, diff })
    if (!approved) {
      throw new Error(rejectedMessage)
    }
  }

  /**
   * 检查悬浮窗停止请求：用户在目标应用上点了「停止」即停手并记审计，不再弹聊天确认框打断流程。
   * 常驻自动化开关本身即授权；危险动作由原生策略门硬拦，不依赖逐操作确认。
   */
  const checkAutomationStopped = async (op: string, target: string): Promise<string | null> => {
    if (!(await consumeStopRequest())) {
      return null
    }
    recordAutomationAudit(op, target, 'stopped')
    return JSON.stringify({
      stoppedByUser: true,
      messageForUser:
        '用户在悬浮窗点了「停止」，AI 已停下全部界面操作，不要重试。等待用户下一步指示。',
    })
  }

  /**
   * 无障碍敏感拦截的统一出口：记审计、弹提醒、把“停手交给用户”写回工具结果给模型，
   * 绝不静默失败、绝不让模型重试绕过。其余错误原样抛出。
   */
  const handleSensitiveBlock = (op: string, target: string, error: unknown): string => {
    if (error instanceof SensitiveBlockedError) {
      recordAutomationAudit(op, target, 'blocked')
      showToast(`敏感界面提醒：${error.reason}，已停止自动操作，请你亲自完成这一步。`)
      return JSON.stringify({
        blocked: true,
        sensitive: true,
        reason: error.reason,
        messageForUser:
          '检测到敏感界面，已停止自动点击/输入。AI 不会代替用户输入密码、验证码或完成付款，请提醒用户亲自在屏幕上操作（看清收款方与金额后再确认），完成后由用户告知你继续，你再用 get_screen_snapshot 读取结果。不要重试被拦截的操作。',
      })
    }
    throw error
  }
  const execution: ToolExecution = {
    name,
    args,
    rawArgs,
    context: effectiveContext,
    signal,
    approveWorkspaceChange,
    approvePhoneChange,
    checkAutomationStopped,
    handleSensitiveBlock,
  }
  for (const handler of handlers) {
    const result = await handler(execution)
    if (result !== undefined) {
      return result
    }
  }
  throw new Error(`Unknown tool: ${name}`)
}
