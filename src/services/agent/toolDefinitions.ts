export type AgentToolDefinition = {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

/** 统一构造工具定义，保证发给模型的 schema 结构与逐个手写时一致。 */
export const defineTool = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required?: string[]
): AgentToolDefinition => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      ...(required ? { required } : {}),
    },
  },
})
