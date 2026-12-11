import { createServer } from 'node:http'

const port = Number(process.argv[process.argv.indexOf('--port') + 1])

const waiting = new Map()
const stepOpenUntil = new Map()

const readBody = req =>
  new Promise(resolve => {
    let text = ''
    req.setEncoding('utf8')
    req.on('data', chunk => (text += chunk))
    req.on('end', () => {
      try {
        resolve(JSON.parse(text || '{}'))
      } catch {
        resolve({})
      }
    })
  })

const reply = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

const stepEvents = name => {
  const until = stepOpenUntil.get(name)
  if (until === undefined) return null
  const time = new Date().toISOString()
  const use = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'step-1', name: 'Bash', input: { command: 'sleep 1' } }] } }
  const result = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'step-1' }] } }
  const events = [use, ...(Date.now() >= until ? [result] : [])]
  return events.map(event => ({ time, type: 'output', content: JSON.stringify(event) }))
}

const sendOrWait = (body, res) => {
  const message = String(body.message)
  if (message.includes('slow-step')) stepOpenUntil.set(body.name, Date.now() + 400)
  if (message.includes('quick')) reply(res, 200, { ok: true, output: 'Done.', sessionId: 'native-fake' })
  else waiting.set(body.name, res)
}

const server = createServer(async (req, res) => {
  if (req.url === '/session/start') {
    const body = await readBody(req)
    reply(res, 200, { ok: true, name: body.name, cwd: body.cwd, created: new Date().toISOString() })
    return
  }
  if (req.url === '/session/send') {
    const body = await readBody(req)
    sendOrWait(body, res)
    return
  }
  if (req.url === '/session/stop') {
    const body = await readBody(req)
    const pending = waiting.get(body.name)
    waiting.delete(body.name)
    if (pending) reply(pending, 500, { ok: false, error: 'session stopped' })
    reply(res, 200, { ok: true })
    return
  }
  if (req.url === '/session/status') {
    reply(res, 200, { ok: true, stats: {} })
    return
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        ok: true,
        version: process.env.FAKE_CLAW_VERSION ?? '7.23.4',
        sessions: 0,
        token: !!process.env.OPENCLAW_SERVER_TOKEN,
        claudeaiMcp: process.env.ENABLE_CLAUDEAI_MCP_SERVERS,
      }),
    )
    return
  }
  if (req.url === '/session/list') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, sessions: [] }))
    return
  }
  if (req.url === '/session/grep') {
    const body = await readBody(req)
    const events = stepEvents(body.name)
    if (events) {
      reply(res, 200, { ok: true, count: events.length, matches: events })
      return
    }
    const step = {
      type: 'assistant',
      message: {
        content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test -- pager', description: 'Run the pager tests' } }],
      },
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({ ok: true, count: 1, matches: [{ time: new Date().toISOString(), type: 'output', content: JSON.stringify(step) }] }),
    )
    return
  }
  if (req.url === '/crash') {
    res.end()
    process.exit(3)
  }
  res.writeHead(404)
  res.end()
})

server.listen(port, '127.0.0.1', () => console.log(`fake clawo on ${port}`))
