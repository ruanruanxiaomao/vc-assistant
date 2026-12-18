import http from 'node:http'

const port = Number(process.env.MOCK_API_PORT || 8091)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
}

const json = (res, status, body) => {
  res.writeHead(status, { ...cors, 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })

const pcmTone = () => {
  const sampleRate = 24000
  const seconds = 0.8
  const samples = sampleRate * seconds
  const buffer = Buffer.alloc(samples * 2)
  for (let i = 0; i < samples; i++) {
    const value = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.08
    buffer.writeInt16LE(Math.round(value * 0x7fff), i * 2)
  }
  return buffer
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    res.end()
    return
  }

  if (req.method === 'GET' && req.url === '/v1/models') {
    json(res, 200, { object: 'list', data: [{ id: 'mock-text', object: 'model' }] })
    return
  }

  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    await readBody(req)
    res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' })
    const chunks = ['这是', '一个', '本地', 'Mock', '测试回复。']
    for (let i = 0; i < chunks.length; i++) {
      const payload = {
        id: 'chatcmpl-mock',
        model: 'mock-text',
        choices: [
          { delta: { content: chunks[i] }, finish_reason: i === chunks.length - 1 ? 'stop' : null },
        ],
      }
      res.write(`data: ${JSON.stringify(payload)}\n\n`)
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    res.write('data: [DONE]\n\n')
    res.end()
    return
  }

  if (req.method === 'POST' && req.url === '/v1/tools/asr') {
    await readBody(req)
    json(res, 200, { text: '你好，请介绍一下你自己。', duration_ms: 1500 })
    return
  }

  if (req.method === 'POST' && req.url === '/v1/tools/tts') {
    await readBody(req)
    res.writeHead(200, { ...cors, 'Content-Type': 'audio/wav' })
    res.end(pcmTone())
    return
  }

  if (req.method === 'POST' && req.url === '/v1/audio/transcriptions') {
    await readBody(req)
    json(res, 200, { text: '这是 OpenAI 兼容识别测试。' })
    return
  }

  if (req.method === 'POST' && req.url === '/v1/audio/speech') {
    await readBody(req)
    res.writeHead(200, { ...cors, 'Content-Type': 'audio/wav' })
    res.end(pcmTone())
    return
  }

  json(res, 404, { error: { message: 'Not found' } })
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Mock API listening on http://127.0.0.1:${port}`)
})
