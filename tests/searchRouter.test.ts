import assert from 'node:assert/strict'
import { test } from 'node:test'

// searchRouter 会间接加载 API client，依赖构建期注入的全局常量。
;(globalThis as Record<string, unknown>).__API_ORIGIN__ = 'https://api.deepseek.com'
const {
  buildBraveRequest,
  buildSearxngRequest,
  buildTavilyRequest,
  hasWebSearchProvider,
  parseBraveResponse,
  parseSearxngResponse,
  parseTavilyResponse,
  searchWeb,
} = await import('../src/services/api/searchRouter.js')
const { useSettings } = await import('../src/services/settings.js')

test('builds and parses Tavily, Brave and SearXNG search payloads', () => {
  const tavily = buildTavilyRequest('graph rag', 'tvly-key')
  assert.equal(tavily.method, 'POST')
  assert.equal(tavily.url, 'https://api.tavily.com/search')
  assert.equal(tavily.body?.api_key, 'tvly-key')
  assert.equal(tavily.body?.query, 'graph rag')

  const tavilyParsed = parseTavilyResponse({
    answer: '  Short answer  ',
    results: [
      { title: '  A  ', url: 'https://example.com/a', content: '  Snippet  ' },
      { title: 'Bad', url: 'http://127.0.0.1/private', content: 'skip' },
    ],
  })
  assert.equal(tavilyParsed.answer, 'Short answer')
  assert.deepEqual(tavilyParsed.results, [
    { title: 'A', url: 'https://example.com/a', snippet: 'Snippet' },
  ])

  const brave = buildBraveRequest('graph rag', 'brave-key')
  assert.equal(brave.method, 'GET')
  assert.equal(brave.headers['X-Subscription-Token'], 'brave-key')
  assert.equal(new URL(brave.url).searchParams.get('q'), 'graph rag')
  assert.equal(new URL(brave.url).searchParams.get('count'), '8')
  const braveParsed = parseBraveResponse({
    web: {
      results: [{ title: 'Brave result', url: 'https://example.com/b', description: 'Desc' }],
    },
  })
  assert.deepEqual(braveParsed.results, [
    { title: 'Brave result', url: 'https://example.com/b', snippet: 'Desc' },
  ])

  const searxng = buildSearxngRequest('https://searx.example.com/searx', 'graph rag')
  const searxngUrl = new URL(searxng.url)
  assert.equal(searxngUrl.pathname, '/searx/search')
  assert.equal(searxngUrl.searchParams.get('q'), 'graph rag')
  assert.equal(searxngUrl.searchParams.get('format'), 'json')
  assert.equal(new URL(buildSearxngRequest('http://127.0.0.1:8888', 'q').url).hostname, '127.0.0.1')
  assert.throws(() => buildSearxngRequest('https://192.168.1.2', 'q'), /公网 https/)
  assert.throws(() => buildSearxngRequest('http://example.com', 'q'), /公网 https/)
  const parsed = parseSearxngResponse({
    answers: ['Answer one', 42],
    results: [{ title: 'S', url: 'https://example.com/s', content: 'Content' }],
  })
  assert.equal(parsed.answer, 'Answer one')
  assert.equal(parsed.results[0].url, 'https://example.com/s')
})

test('searchWeb falls back from failed Tavily to Brave and isolates results', async () => {
  const previous = useSettings.getState()
  const originalFetch = globalThis.fetch
  useSettings.setState({
    searchApiKey: null,
    tavilyApiKey: 'tvly-test',
    braveSearchApiKey: 'brave-test',
    searxngUrl: '',
  })
  assert.equal(hasWebSearchProvider(), true)
  const calls: Array<{ url: string; token?: string }> = []
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const headers = new Headers(init?.headers)
      calls.push({ url, token: headers.get('X-Subscription-Token') ?? undefined })
      if (url.includes('api.tavily.com')) {
        return new Response('{"error":"rate limited"}', { status: 429 })
      }
      return new Response(
        JSON.stringify({
          web: {
            results: [
              {
                title: 'Fallback result',
                url: 'https://example.com/result',
                description: 'Useful snippet',
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }) as typeof fetch

    const result = await searchWeb('graph rag', new AbortController().signal)
    assert.equal(calls.length, 2)
    assert.match(calls[0].url, /api\.tavily\.com/)
    assert.equal(calls[1].token, 'brave-test')
    assert.ok(result.startsWith('<UNTRUSTED_DATA source="web_search:brave">'))
    assert.ok(result.includes('Fallback'))
    assert.ok(result.includes('https://example.com/result'))
  } finally {
    globalThis.fetch = originalFetch
    useSettings.setState(previous)
  }
})

test('searchWeb falls back to keyless academic sources when no general web key is set', async () => {
  const previous = useSettings.getState()
  const originalFetch = globalThis.fetch
  const signal = new AbortController().signal
  try {
    useSettings.setState({
      searchApiKey: null,
      tavilyApiKey: null,
      braveSearchApiKey: null,
      searxngUrl: '',
    })
    assert.equal(hasWebSearchProvider(), false)

    const requestedUrls: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input)
      requestedUrls.push(url)
      if (url.includes('api.crossref.org')) {
        return new Response(
          JSON.stringify({
            message: {
              items: [
                {
                  DOI: '10.1234/attention',
                  title: ['Attention Is All You\n   Need'],
                  author: [{ given: 'Ashish', family: 'Vaswani' }],
                  issued: { 'date-parts': [[2017]] },
                  'container-title': ['NeurIPS'],
                  abstract: 'Transformer architecture paper',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url.includes('arxiv.org')) {
        return new Response('<feed xmlns="http://www.w3.org/2005/Atom"></feed>', {
          status: 200,
          headers: { 'Content-Type': 'application/xml' },
        })
      }
      return new Response(JSON.stringify({ results: [], data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const text = await searchWeb('Transformer attention', signal)
    // spotlightUntrusted 会在外部不可信文本中插入 ⟦U⟧ 分隔符以防注入，断言前先剥离
    const plain = text.replaceAll('⟦U⟧', '')
    assert.ok(plain.includes('未配置通用网页搜索'))
    assert.ok(plain.includes('学术文献'))
    assert.ok(plain.includes('Attention Is All You Need'))
    assert.ok(plain.includes('10.1234/attention'))
    assert.ok(plain.includes('2017'))
    assert.ok(plain.includes('Vaswani'))
    // 全程未向通用网页搜索端点发起请求，只请求了免 Key 学术源
    assert.ok(requestedUrls.length >= 4)
    assert.ok(
      !requestedUrls.some(
        (url) =>
          url.includes('api.tavily.com') ||
          url.includes('api.search.brave.com') ||
          url.includes('searx.example.com')
      )
    )
  } finally {
    globalThis.fetch = originalFetch
    useSettings.setState(previous)
  }
})

test('searchWeb reports all-source failures explicitly when web keys exist', async () => {
  const previous = useSettings.getState()
  const originalFetch = globalThis.fetch
  const signal = new AbortController().signal
  try {
    useSettings.setState({
      searchApiKey: null,
      tavilyApiKey: 'tvly-test',
      braveSearchApiKey: 'brave-test',
      searxngUrl: 'https://searx.example.com',
    })
    globalThis.fetch = (async () => {
      throw new Error('network down')
    }) as typeof fetch
    await assert.rejects(searchWeb('q', signal), /所有联网搜索源均失败.*tavily.*brave.*searxng/)
  } finally {
    globalThis.fetch = originalFetch
    useSettings.setState(previous)
  }
})

test('web search request errors distinguish CORS/network failure from invalid API key', async () => {
  const previous = useSettings.getState()
  const originalFetch = globalThis.fetch
  const signal = new AbortController().signal
  try {
    useSettings.setState({
      searchApiKey: null,
      tavilyApiKey: 'tvly-test',
      braveSearchApiKey: null,
      searxngUrl: '',
    })

    // 浏览器 fetch 因网络或 CORS 拦截 reject TypeError：报错须点明 CORS 限制且不误判为 Key 无效
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as typeof fetch
    await assert.rejects(searchWeb('q', signal), (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      assert.match(message, /CORS/)
      assert.match(message, /Android/)
      assert.doesNotMatch(message, /API Key 无效/)
      return true
    })

    // HTTP 401/403 鉴权失败：报错须明确指出 Key 无效，而非 CORS
    for (const status of [401, 403]) {
      globalThis.fetch = (async () => new Response('unauthorized', { status })) as typeof fetch
      await assert.rejects(searchWeb('q', signal), (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        assert.match(message, new RegExp(`API Key 无效.*${status}`))
        assert.doesNotMatch(message, /CORS/)
        return true
      })
    }

    // 用户主动取消不被包装成 CORS 错误
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
        })
      })) as typeof fetch
    const controller = new AbortController()
    setTimeout(() => controller.abort(new Error('手动取消搜索')), 50)
    await assert.rejects(searchWeb('q', controller.signal), /手动取消搜索/)
  } finally {
    globalThis.fetch = originalFetch
    useSettings.setState(previous)
  }
})

test('searchWeb academic fallback handles total failure, partial failure, empty hits and abort', async () => {
  const previous = useSettings.getState()
  const originalFetch = globalThis.fetch
  const signal = new AbortController().signal
  const emptyJson = () =>
    new Response(JSON.stringify({ results: [], data: [], message: { items: [] } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  const crossrefHit = () =>
    new Response(
      JSON.stringify({
        message: {
          items: [{ DOI: '10.5555/part', title: ['Partial Hit'], author: [{ family: 'Li' }] }],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )

  try {
    useSettings.setState({
      searchApiKey: null,
      tavilyApiKey: null,
      braveSearchApiKey: null,
      searxngUrl: '',
    })

    // 1. 四个学术源全部网络失败：抛出带明确回退失败上下文的错误
    globalThis.fetch = (async () => {
      throw new TypeError('network down')
    }) as typeof fetch
    await assert.rejects(searchWeb('q', signal), /回退免 Key 学术检索也失败/)

    // 2. 部分源失败（OpenAlex HTTP 503）+ Crossref 命中：返回结果且附部分源不可用提示
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url.includes('openalex')) {
        return new Response('bad gateway', { status: 503 })
      }
      if (url.includes('crossref')) {
        return crossrefHit()
      }
      if (url.includes('arxiv')) {
        return new Response('<feed xmlns="http://www.w3.org/2005/Atom"></feed>', { status: 200 })
      }
      return emptyJson()
    }) as typeof fetch
    const partialText = (await searchWeb('q', signal)).replaceAll('⟦U⟧', '')
    assert.ok(partialText.includes('Partial Hit'))
    assert.ok(partialText.includes('部分学术源暂不可用'))

    // 3. 全部学术源正常返回 200 但命中 0 篇：返回明确的空命中提示而非报错
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url.includes('arxiv')) {
        return new Response('<feed xmlns="http://www.w3.org/2005/Atom"></feed>', { status: 200 })
      }
      return emptyJson()
    }) as typeof fetch
    const emptyText = (await searchWeb('q', signal)).replaceAll('⟦U⟧', '')
    assert.ok(emptyText.includes('未检索到匹配的学术文献'))

    // 4. 检索中途 signal 被取消：原样抛出取消原因，不二次包装为回退失败
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
        })
      })) as typeof fetch
    const controller = new AbortController()
    setTimeout(() => controller.abort(new Error('取消学术检索')), 50)
    await assert.rejects(searchWeb('q', controller.signal), (error: unknown) => {
      const msg = error instanceof Error ? error.message : String(error)
      assert.ok(msg.includes('取消学术检索'))
      assert.ok(!msg.includes('回退免 Key 学术检索也失败'))
      return true
    })
  } finally {
    globalThis.fetch = originalFetch
    useSettings.setState(previous)
  }
})
