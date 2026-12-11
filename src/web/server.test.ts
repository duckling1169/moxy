import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import type { Moxy } from '../app.js'
import type { Snapshot, StateDelta } from '../contracts/api.js'
import { applyStateDelta } from '../contracts/state-delta.js'
import * as commands from '../shared/exec.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import type { FakeTurnAnswer } from '../testing/fake-adapter.js'
import { temporaryHome } from '../testing/harness.js'
import { ALLOWED_LOGIN, startTestMoxy, webCall as call, webJson as json } from '../testing/test-moxy.js'

function applySseEvent(current: Snapshot | null, raw: string): Snapshot | null {
  const match = /^event: (state|delta)\ndata: (.*)$/m.exec(raw)
  if (!match?.[1] || !match[2]) return null
  if (match[1] === 'state') return JSON.parse(match[2]) as Snapshot
  if (!current) throw new Error('Received delta before initial state')
  const applied = applyStateDelta(current, JSON.parse(match[2]) as StateDelta)
  if (applied.status !== 'applied') throw new Error(`Unexpected delta status: ${applied.status}`)
  return applied.snapshot
}

function drainEvents(buffered: string, current: Snapshot | null): { snapshots: Snapshot[]; current: Snapshot | null; rest: string } {
  const results: Snapshot[] = []
  let rest = buffered
  let state = current
  let end: number
  while ((end = rest.indexOf('\n\n')) >= 0) {
    const next = applySseEvent(state, rest.slice(0, end))
    rest = rest.slice(end + 2)
    if (next) {
      state = next
      results.push(next)
    }
  }
  return { snapshots: results, current: state, rest }
}

async function* snapshots(moxy: Moxy): AsyncGenerator<Snapshot> {
  const response = await call(moxy, '/api/events')
  if (!response.body) throw new Error('Expected SSE response body')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffered = ''
  let current: Snapshot | null = null
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      const drained = drainEvents(buffered + value, current)
      buffered = drained.rest
      current = drained.current
      yield* drained.snapshots
    }
  } finally {
    await reader.cancel()
  }
}

async function until(stream: AsyncGenerator<Snapshot>, done: (snapshot: Snapshot) => boolean): Promise<Snapshot> {
  for (;;) {
    const next = await stream.next()
    if (next.done) throw new Error('the event stream ended')
    if (done(next.value)) return next.value
  }
}

const answered = (text: string) => (snapshot: Snapshot) =>
  snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'completed' && entry.turn.output === text)

describe('web server', () => {
  it('serves engine models, persists settings, and streams limit refreshes with protected writes', async () => {
    let reads = 0
    const moxy = await startTestMoxy({
      limitReaders: {
        codex: async () => {
          reads++
          return [{ name: '5-hour', usedPercent: 42, resetsAt: null, stale: false, observedAt: new Date().toISOString() }]
        },
        agy: async () => [],
        claude: async () => {
          throw new Error('Claude must only be explicitly refreshed in this test')
        },
      },
      models: {
        get: async engine => ({
          engine,
          models: [{ id: 'test-model', label: 'Test model', efforts: ['low', 'high'], defaultEffort: 'low', isDefault: true }],
          error: null,
        }),
      },
    })
    expect(await json(call(moxy, '/api/models/codex'))).toMatchObject({ engine: 'codex', models: [{ id: 'test-model' }] })
    expect((await call(moxy, '/api/models/unknown')).status).toBe(400)
    const stream = snapshots(moxy)
    expect((await until(stream, () => true)).settings).toEqual({ limitsRefreshMinutes: 5 })
    expect(
      (await call(moxy, '/api/limits/codex/refresh', { method: 'POST', body: {}, headers: { Origin: 'https://evil.example' } })).status,
    ).toBe(403)
    expect(reads).toBe(0)
    await call(moxy, '/api/limits/codex/refresh', { method: 'POST', body: {} })
    const refreshed = await until(stream, snapshot => snapshot.limits.some(entry => entry.engine === 'codex' && entry.limits.length > 0))
    expect(refreshed.limits.find(entry => entry.engine === 'codex')).toMatchObject({
      limits: [{ usedPercent: 42 }],
      error: null,
      busy: false,
    })
    expect(reads).toBe(1)
    expect(await json(call(moxy, '/api/settings', { method: 'POST', body: { limitsRefreshMinutes: 0 } }))).toEqual({
      limitsRefreshMinutes: 0,
    })
    expect((await until(stream, snapshot => snapshot.settings.limitsRefreshMinutes === 0)).revision).toBeGreaterThan(refreshed.revision)
    expect(JSON.parse(await (await import('node:fs/promises')).readFile(moxy.paths.config, 'utf8'))).toMatchObject({
      allowedLogins: [ALLOWED_LOGIN],
      limitsRefreshMinutes: 0,
    })
    expect((await call(moxy, '/api/settings', { method: 'POST', body: { limitsRefreshMinutes: -1 } })).status).toBe(400)
    expect((await call(moxy, '/api/limits/unknown/refresh', { method: 'POST', body: {} })).status).toBe(400)
    await stream.return(undefined)
  })

  it('answers allowed Tailscale logins and refuses everyone else', async () => {
    const moxy = await startTestMoxy()
    expect(await json(call(moxy, '/health', { headers: { 'Tailscale-User-Login': '' } }))).toEqual({ ok: true, app: 'moxy' })
    expect((await call(moxy, '/api/state', { headers: { 'Tailscale-User-Login': '' } })).status).toBe(401)
    expect((await call(moxy, '/api/state', { headers: { 'Tailscale-User-Login': 'someone@example.net' } })).status).toBe(403)
    expect(await json(call(moxy, '/api/state'))).toMatchObject({
      login: ALLOWED_LOGIN,
      orchestrator: { engine: 'claude' },
      tasks: [],
      workers: [],
    })
  })

  it('explains when the allowlist denies every Tailscale login', async () => {
    const home = await temporaryHome()
    await writeFile(join(home, 'config.json'), JSON.stringify({ allowedLogins: [] }))
    const moxy = await startTestMoxy({ home })
    const response = await call(moxy, '/api/events')
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: `No Tailscale logins are allowed. Add ${ALLOWED_LOGIN} to allowedLogins in Moxy's config.json.`,
    })
  })

  it('refuses writes that are not JSON or come from another site', async () => {
    const moxy = await startTestMoxy()
    const host = `127.0.0.1:${moxy.webPort}`
    const blocked: Record<string, string>[] = [
      { Origin: `https://${host}` },
      { Origin: `http://${host}/path` },
      { Origin: 'http://evil.example', 'X-Forwarded-Host': 'evil.example' },
    ]
    for (const headers of blocked) {
      expect((await call(moxy, '/api/messages', { method: 'POST', body: { text: 'hi' }, headers })).status).toBe(403)
    }
    expect(
      (await call(moxy, '/api/messages', { method: 'POST', body: { text: 'hi' }, headers: { Origin: `http://${host}` } })).status,
    ).toBe(200)
    const crossSite = await call(moxy, '/api/messages', {
      method: 'POST',
      body: { text: 'hi' },
      headers: { Origin: 'https://evil.example' },
    })
    expect(crossSite.status).toBe(403)
    const form = await call(moxy, '/api/messages', { method: 'POST', headers: { 'Content-Type': 'text/plain' } })
    expect(form.status).toBe(403)
    expect(await json(call(moxy, '/api/messages', { method: 'POST', body: { text: '  ' } }))).toEqual({ error: 'text: text is required' })
  })

  it.each(['fails', 'is missing'])(
    'accepts same-origin HTTPS tailnet writes from an allowed login when the Tailscale CLI %s',
    async failure => {
      const moxy = await startTestMoxy()
      const lookup = vi.spyOn(commands, 'exec')
      if (failure === 'fails') lookup.mockResolvedValueOnce({ code: 1, stdout: '', stderr: 'status unavailable' })
      else lookup.mockRejectedValueOnce(Object.assign(new Error('spawn tailscale ENOENT'), { code: 'ENOENT' }))
      const host = 'moxy.tail-example.ts.net'
      const origin = `https://${host}`
      const post = (headers: Record<string, string>) =>
        new Promise<number | undefined>((resolve, reject) => {
          const req = request(
            `http://127.0.0.1:${moxy.webPort}/api/messages`,
            { method: 'POST', headers: { 'Content-Type': 'application/json', 'Tailscale-User-Login': ALLOWED_LOGIN, ...headers } },
            res => {
              res.resume()
              res.on('end', () => resolve(res.statusCode))
              res.on('error', reject)
            },
          )
          req.on('error', reject)
          req.end('{"text":"Hello"}')
        })
      try {
        expect(await post({ Host: host, Origin: origin, 'Tailscale-User-Login': '' })).toBe(401)
        expect(await post({ Host: host, Origin: origin, 'Tailscale-User-Login': 'outsider@example.com' })).toBe(403)
        expect(lookup).not.toHaveBeenCalled()

        expect(await post({ Host: host, Origin: origin })).toBe(200)
        expect(lookup).toHaveBeenCalledWith('tailscale', ['status', '--json'], { timeoutMs: 3000 })
        const blocked: Record<string, string>[] = [
          { Host: host },
          { Host: host, Origin: `http://${host}` },
          { Host: host, Origin: `${origin}:444` },
          { Host: host, Origin: 'https://other.tail-example.ts.net', 'X-Forwarded-Host': 'other.tail-example.ts.net' },
          { Host: 'evil.example', Origin: 'https://evil.example' },
        ]
        for (const headers of blocked) {
          expect(await post(headers)).toBe(403)
        }
        expect(lookup).toHaveBeenCalledTimes(1)
      } finally {
        lookup.mockRestore()
      }
    },
  )

  it('retries a failed Moxy turn and sets the next turn model and effort', async () => {
    const replies: FakeTurnAnswer[] = [
      { output: '', error: 'usage limit reached', nativeSessionId: null },
      { output: 'Hi!', error: null, nativeSessionId: 'native-1' },
    ]
    const adapter = new FakeAdapter({
      reply: () => {
        const next = replies.shift()
        if (!next) throw new Error('Unexpected extra reply')
        return next
      },
    })
    const moxy = await startTestMoxy({ adapters: adapter, orchestratorAvailable: engine => engine === 'claude' })
    const stream = snapshots(moxy)
    await call(moxy, '/api/messages', { method: 'POST', body: { text: 'Hello' } })
    const failed = await until(stream, snapshot =>
      snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'failed'),
    )
    const turn = failed.conversation.find(entry => entry.role === 'orchestrator')
    expect(turn).toMatchObject({ turn: { error: 'usage limit reached', retried: false } })

    const settings = await json(
      call(moxy, '/api/orchestrator/settings', { method: 'POST', body: { engine: 'claude', model: 'claude-opus-5-5', effort: 'high' } }),
    )
    expect(settings).toMatchObject({ engine: 'claude', model: 'claude-opus-5-5', effort: 'high' })
    await call(moxy, '/api/orchestrator/retry', { method: 'POST', body: { turnId: turn?.role === 'orchestrator' ? turn.turn.id : -1 } })
    const retried = await until(stream, answered('Hi!'))
    expect(retried.conversation.at(-1)).toMatchObject({ turn: { model: 'claude-opus-5-5', effort: 'high' } })
    expect(retried.orchestrator).toEqual({ engine: 'claude', model: 'claude-opus-5-5', effort: 'high' })
    await stream.return(undefined)
  })

  it('says what is wrong with an unknown worker or route', async () => {
    const moxy = await startTestMoxy()
    for (const path of ['/api/workers/nope', '/api/workers/nope/activity', '/api/tasks/nope']) {
      const response = await call(moxy, path)
      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({ error: expect.stringContaining('nope') as unknown })
    }
    expect((await call(moxy, '/api/orchestrator/retry', { method: 'POST', body: { turnId: 999 } })).status).toBe(404)
    expect((await call(moxy, '/api/nothing')).status).toBe(404)
  })

  it('logs unexpected failures and returns a generic server error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const moxy = await startTestMoxy({
        models: {
          get: async () => {
            throw new Error('private discovery error')
          },
        },
      })
      const response = await call(moxy, '/api/models/codex')
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ error: 'internal error' })
      expect(log).toHaveBeenCalledWith(expect.stringContaining('private discovery error'))
    } finally {
      log.mockRestore()
    }
  })

  it('returns a public validation error for malformed JSON', async () => {
    const moxy = await startTestMoxy()
    const response = await fetch(`http://127.0.0.1:${moxy.webPort}/api/messages`, {
      method: 'POST',
      headers: { 'Tailscale-User-Login': ALLOWED_LOGIN, 'Content-Type': 'application/json' },
      body: '{',
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'request body is not JSON' })
  })

  it('serves the web app once it is built', async () => {
    const staticDir = join(await temporaryHome(), 'dist')
    const moxy = await startTestMoxy({ staticDir })
    expect((await call(moxy, '/')).status).toBe(503)
    await mkdir(staticDir)
    await writeFile(join(staticDir, 'index.html'), '<title>Moxy</title>')
    const page = await call(moxy, '/')
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('<title>Moxy</title>')
  })

  it('stops only when asked from its own machine', async () => {
    const moxy = await startTestMoxy()
    const remote = await call(moxy, '/api/shutdown', { method: 'POST', body: {} })
    expect(remote.status).toBe(403)
    const localToken = (await readFile(moxy.paths.webToken, 'utf8')).trim()
    const local = await json(
      call(moxy, '/api/shutdown', {
        method: 'POST',
        body: {},
        headers: { 'Tailscale-User-Login': '', Authorization: `Bearer ${localToken}` },
      }),
    )
    expect(local).toEqual({ pid: process.pid })
    await moxy.stopped
    await expect(fetch(`http://127.0.0.1:${moxy.webPort}/health`)).rejects.toThrow()
  })
})
