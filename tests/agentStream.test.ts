import assert from 'node:assert/strict'
import { test } from 'node:test'

;(globalThis as Record<string, unknown>).__API_ORIGIN__ = 'https://api.deepseek.com'
const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, String(value)),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  },
})
const { useSettings } = await import('../src/services/settings.js')
const { streamAgentChat } = await import('../src/services/agent/agent.js')

type RequestBody = {
  messages?: Array<{ role?: string; content?: unknown }>
}

type CapturedEvent = {
  type: string
  index?: number
  delta?: Record<string, unknown>
  usage?: { input_tokens?: number; output_tokens?: number }
}

const sseResponse = (frames: unknown[]) => {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const frame of frames) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`))
        }
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } }
  )
}

const runAgent = async (responses: Response[]) => {
  useSettings.setState({
    capabilityProfile: 'full',
    toolPolicyOverrides: {},
    systemAccessEnabled: true,
    systemPhoneFilesEnabled: true,
    systemShellEnabled: true,
    systemAutomationEnabled: true,
    systemAppsEnabled: true,
    systemFilesEnabled: true,
    webDownloadsEnabled: true,
    browserControlEnabled: true,
  })
  const originalFetch = globalThis.fetch
  const requests: RequestBody[] = []
  let index = 0
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')) as RequestBody)
    return responses[index++]
  }) as typeof fetch
  const events: CapturedEvent[] = []
  const traces: unknown[] = []
  const todos: unknown[] = []
  try {
    for await (const event of streamAgentChat(
      {
        baseUrl: 'https://api.deepseek.com',
        apiKey: 'test-key',
        model: 'deepseek-chat',
        maxContextTokens: 100_000,
        onAgentTrace: (trace) => traces.push(trace),
        onTodos: (value) => todos.push(value),
      },
      {
        system: 'BASE_SYSTEM',
        messages: [{ role: 'user', content: 'hi' }],
        fullAgent: true,
        search: true,
        memory: true,
        skills: true,
      },
      { searchApiKey: null },
      new AbortController().signal
    )) {
      events.push(event as unknown as CapturedEvent)
    }
  } finally {
    globalThis.fetch = originalFetch
  }
  return { events, traces, todos, requests }
}

test('agent stream emits reasoning, text and tool rounds over SSE', async () => {
  const { events, traces, todos, requests } = await runAgent([
    sseResponse([
      { choices: [{ delta: { reasoning_content: 'think' } }] },
      { choices: [{ delta: { content: 'Hel' } }] },
      {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_1',
                  function: { name: 'update_todo', arguments: '{"todos":[' },
                },
              ],
            },
          },
        ],
      },
      {
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, function: { arguments: '{"text":"a","done":false}]}' } }],
            },
          },
        ],
      },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      { usage: { prompt_tokens: 10, completion_tokens: 5 } },
    ]),
    sseResponse([
      { choices: [{ delta: { content: 'Done' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
      { usage: { prompt_tokens: 20, completion_tokens: 7 } },
    ]),
  ])

  assert.deepEqual(
    events.map((event) => event.type),
    [
      'message_start',
      'content_block_start',
      'content_block_delta',
      'content_block_start',
      'content_block_delta',
      'content_block_stop',
      'content_block_stop',
      'content_block_start',
      'content_block_delta',
      'content_block_stop',
      'content_block_start',
      'content_block_delta',
      'content_block_stop',
      'message_delta',
      'message_stop',
    ]
  )
  assert.equal(events[2].delta?.thinking, 'think')
  assert.equal(events[4].delta?.text, 'Hel')
  assert.equal(events[8].delta?.thinking, '\n任务清单已更新。')
  assert.equal(events[11].delta?.text, 'Done')
  assert.deepEqual(events[13].delta, { stop_reason: 'end_turn', stop_sequence: null })
  assert.deepEqual(events[13].usage, {
    input_tokens: 20,
    output_tokens: 7,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  })
  assert.equal(requests.length, 2)
  const system = String(requests[0].messages?.[0]?.content)
  assert.ok(system.includes('BASE_SYSTEM'))
  assert.ok(system.includes('你正在以 Agent 模式工作'))
  assert.ok(system.includes('- 文件任务使用 list_files'))
  assert.ok(requests[1].messages?.some((message) => message.role === 'tool'))
  assert.deepEqual(traces, [
    [
      {
        name: 'update_todo',
        arguments: '{"todos":[{"text":"a","done":false}]}',
        result: '{"updated":1,"completed":0,"total":1}',
        failed: false,
      },
    ],
  ])
  assert.equal((todos[0] as Array<{ text: string }>)[0].text, 'a')
})

test('agent stream accepts a non-streaming JSON completion', async () => {
  const payload = new Response(
    JSON.stringify({
      choices: [{ message: { content: 'Plain' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 3, completion_tokens: 4 },
    }),
    { headers: { 'Content-Type': 'application/json' } }
  )
  const { events } = await runAgent([payload])
  const texts = events
    .filter((event) => event.type === 'content_block_delta')
    .map((event) => event.delta?.text)
  assert.deepEqual(texts, ['Plain'])
  assert.equal(events.at(-2)?.usage?.input_tokens, 3)
  assert.equal(events.at(-2)?.usage?.output_tokens, 4)
})
