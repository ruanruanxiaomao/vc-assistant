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
const { readServerSentEvents } = await import('../src/services/api/sse.js')
const { ApiError } = await import('../src/services/api/client.js')
const { isRetryableApiError } = await import('../src/services/api/errors.js')
const { cacheAgentCheckpoint, clearAgentCheckpointCache, getCachedAgentCheckpoint } =
  await import('../src/services/agent/checkpoints.js')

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

test('SSE idle watchdog aborts a stalled stream with a retryable interrupted error', async () => {
  const stream = new ReadableStream<Uint8Array>({
    start() {
      // 只打开不推送，模拟 TCP 半开连接。
    },
  })
  const events = readServerSentEvents(stream, undefined, { idleTimeoutMs: 80 })
  await assert.rejects(
    () => events.next(),
    (error: unknown) =>
      error instanceof ApiError &&
      error.kind === 'interrupted' &&
      isRetryableApiError(error)
  )
})

test('agent retries a round that drops before first output without duplicating text or tools', async () => {
  const empty = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'stale-think' } }] })}\n\n`
          )
        )
        controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } }
  )
  const { events, traces, requests } = await runAgent([
    empty,
    sseResponse([
      {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_retry',
                  function: { name: 'update_todo', arguments: '{"todos":[]}' },
                },
              ],
            },
          },
        ],
      },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ]),
    sseResponse([
      { choices: [{ delta: { content: 'Done' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]),
  ])
  const texts = events
    .filter((event) => event.type === 'content_block_delta')
    .map((event) => event.delta?.text)
    .filter((value): value is string => typeof value === 'string')
  assert.deepEqual(texts, ['Done'])
  assert.equal(requests.length, 3)
  assert.equal(traces.length, 1)
  assert.equal((traces[0] as Array<{ name: string }>).length, 1)
})

test('agent persists a complete per-tool checkpoint before a later network failure', async () => {
  const originalFetch = globalThis.fetch
  const controller = new AbortController()
  let requestCount = 0
  globalThis.fetch = (async () => {
    requestCount += 1
    if (requestCount === 1) {
      return sseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_cp',
                    function: {
                      name: 'update_todo',
                      arguments: '{"todos":[{"text":"step","done":false}]}',
                    },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      ])
    }
    controller.abort(new Error('offline'))
    throw new ApiError('network', 'offline')
  }) as typeof fetch
  clearAgentCheckpointCache()
  try {
    await assert.rejects(async () => {
      for await (const event of streamAgentChat(
        {
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'test-key',
          model: 'deepseek-chat',
          maxContextTokens: 100_000,
          checkpointId: 'cp-per-step',
        },
        {
          system: 'BASE_SYSTEM',
          messages: [{ role: 'user', content: 'hi' }],
          fullAgent: true,
        },
        { searchApiKey: null },
        controller.signal
      )) {
        void event
      }
    })
  } finally {
    globalThis.fetch = originalFetch
  }
  const checkpoint = getCachedAgentCheckpoint('cp-per-step')
  assert.ok(checkpoint)
  assert.ok(
    checkpoint.messages.some(
      (message) =>
        message.role === 'assistant' &&
        message.tool_calls?.some((call) => call.id === 'call_cp') === true
    )
  )
  assert.ok(
    checkpoint.messages.some(
      (message) => message.role === 'tool' && message.tool_call_id === 'call_cp'
    )
  )
  clearAgentCheckpointCache()
})

test('typing continue inherits and repairs the previous agent checkpoint intact', async () => {
  const largeResult = 'R'.repeat(24_000)
  cacheAgentCheckpoint({
    id: 'cp-old',
    updatedAt: Date.now(),
    nextIndex: 3,
    messages: [
      { role: 'user', content: 'read a.md' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_large',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":"a.md"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_large', name: 'read_file', content: largeResult },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_orphan',
            type: 'function',
            function: { name: 'write_file', arguments: '{"path":"a.md"}' },
          },
        ],
      },
    ],
  })
  const originalFetch = globalThis.fetch
  const requests: RequestBody[] = []
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')) as RequestBody)
    return sseResponse([
      { choices: [{ delta: { content: 'Resumed' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ])
  }) as typeof fetch
  try {
    for await (const event of streamAgentChat(
      {
        baseUrl: 'https://api.deepseek.com',
        apiKey: 'test-key',
        model: 'deepseek-chat',
        maxContextTokens: 100_000,
        checkpointId: 'cp-new',
        inheritCheckpointId: 'cp-old',
      },
      {
        system: 'BASE_SYSTEM',
        messages: [{ role: 'user', content: '继续' }],
        fullAgent: true,
      },
      { searchApiKey: null },
      new AbortController().signal
    )) {
      void event
    }
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(requests.length, 1)
  const sent = requests[0].messages ?? []
  assert.ok(
    sent.some(
      (message) =>
        message.role === 'tool' &&
        message.content === largeResult
    )
  )
  assert.ok(
    sent.some(
      (message) =>
        message.role === 'tool' &&
        message.content !== largeResult &&
        String(message.content).includes('核查目标当前状态')
    )
  )
  const last = sent.at(-1)
  assert.equal(last?.role, 'user')
  assert.equal(last?.content, '继续')
  assert.equal(getCachedAgentCheckpoint('cp-old'), undefined)
  assert.equal(getCachedAgentCheckpoint('cp-new'), undefined)
})

test('agent stops a doom loop after three identical tool rounds and injects a correction', async () => {
  const repeatedTool = () =>
    sseResponse([
      {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_read',
                  function: { name: 'read_file', arguments: '{"path":"a.md"}' },
                },
              ],
            },
          },
        ],
      },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ])
  const { events, traces, requests } = await runAgent([
    repeatedTool(),
    repeatedTool(),
    repeatedTool(),
    sseResponse([
      { choices: [{ delta: { content: 'Stopped loop' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]),
  ])
  assert.equal(requests.length, 4)
  assert.equal(traces.length, 2)
  assert.equal((traces[1] as Array<{ name: string }>).length, 2)
  const fourthRequest = JSON.stringify(requests[3].messages ?? [])
  assert.ok(fourthRequest.includes('检测到连续 3 次重复调用相同工具与参数'))
  const texts = events
    .filter((event) => event.type === 'content_block_delta')
    .map((event) => event.delta?.text)
    .filter((value): value is string => typeof value === 'string')
  assert.ok(texts.includes('Stopped loop'))
})

test('queued messages pause instead of auto-sending when a reply errors', async () => {
  const runtime = globalThis as Record<string, unknown>
  const previousWindow = runtime.window
  const previousDocument = runtime.document
  const previousRaf = runtime.requestAnimationFrame
  const previousCancelRaf = runtime.cancelAnimationFrame
  const previousFetch = globalThis.fetch
  runtime.window = globalThis
  runtime.document = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
  }
  runtime.requestAnimationFrame = () => 1
  runtime.cancelAnimationFrame = () => {}
  const settingsBefore = useSettings.getState()
  useSettings.setState({
    agentMode: false,
    memoryMode: 'off',
    skillsEnabled: false,
    apiProtocol: 'deepseek',
    autoReadAloud: false,
    apiKey: 'test-key',
  })
  const { sendTextMessage } = await import('../src/services/chat/replyActions.js')
  const { useChatStore } = await import('../src/services/chat/store.js')
  const { enqueueDraft, useMessageQueue } = await import('../src/services/chat/messageQueue.js')
  const { useToast } = await import('../src/components/base/toastState.js')
  useChatStore.setState({
    ready: true,
    importingHistory: false,
    sessions: [],
    sessionCache: {},
    sessionLoadErrors: {},
    sessionSaveErrors: {},
    activeId: null,
    streaming: {},
  })
  let releaseFetch = () => {}
  let markFetchStarted = () => {}
  const fetchStarted = new Promise<void>((resolve) => {
    markFetchStarted = resolve
  })
  globalThis.fetch = (async () => {
    markFetchStarted()
    await new Promise<void>((resolve) => {
      releaseFetch = resolve
    })
    return new Response(JSON.stringify({ error: { message: 'unauthorized' } }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch
  try {
    const submission = sendTextMessage(null, 'a')
    assert.ok(submission)
    enqueueDraft(submission.sessionId, { text: 'second', attachments: [], quotes: [] })
    await Promise.race([
      fetchStarted,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('stream request did not start')), 2_000)
      ),
    ])
    releaseFetch()
    for (
      let index = 0;
      index < 100 && useChatStore.getState().streaming[submission.sessionId];
      index += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(useMessageQueue.getState().queues[submission.sessionId]?.length, 1)
    assert.equal(useToast.getState().message, '当前回复中断，排队消息已暂停发送')
  } finally {
    globalThis.fetch = previousFetch
    useMessageQueue.setState({ queues: {}, steering: {} })
    useChatStore.setState({
      ready: false,
      importingHistory: false,
      sessions: [],
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
      streaming: {},
    })
    useSettings.setState({
      agentMode: settingsBefore.agentMode,
      memoryMode: settingsBefore.memoryMode,
      skillsEnabled: settingsBefore.skillsEnabled,
      apiProtocol: settingsBefore.apiProtocol,
      autoReadAloud: settingsBefore.autoReadAloud,
      apiKey: settingsBefore.apiKey,
    })
    runtime.window = previousWindow
    runtime.document = previousDocument
    runtime.requestAnimationFrame = previousRaf
    runtime.cancelAnimationFrame = previousCancelRaf
  }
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
