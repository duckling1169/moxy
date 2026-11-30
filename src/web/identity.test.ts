import { readFile } from 'node:fs/promises'
import { Agent, get, request } from 'node:http'

import { expect, it, onTestFinished, vi } from 'vitest'

import { listenOnLoopback } from '../shared/http.js'
import { ALLOWED_LOGIN, startTestMoxy, webCall } from '../testing/test-moxy.js'
import { writeCheck } from './identity.js'

it('trusts a Tailscale peer once per keep-alive socket', async () => {
  const lookup = vi.fn(() => Promise.resolve(true))
  const moxy = await startTestMoxy({ testOrPreviewTailscalePeerLookup: lookup })
  const agent = new Agent({ keepAlive: true, maxSockets: 1 })
  onTestFinished(() => agent.destroy())
  const state = () =>
    new Promise<number | undefined>((resolve, reject) => {
      get(`http://127.0.0.1:${moxy.webPort}/api/state`, { agent, headers: { 'Tailscale-User-Login': ALLOWED_LOGIN } }, res => {
        res.resume()
        res.on('end', () => resolve(res.statusCode))
        res.on('error', reject)
      }).on('error', reject)
    })
  expect(await state()).toBe(200)
  expect(await state()).toBe(200)
  expect(lookup).toHaveBeenCalledTimes(1)
  agent.destroy()
  expect(await state()).toBe(200)
  expect(lookup).toHaveBeenCalledTimes(2)
})

it.each(['/api/state', '/api/events', '/api/uploads', '/mcp'])('ignores a login from another process on %s', async path => {
  const moxy = await startTestMoxy({ testOrPreviewTailscalePeerLookup: () => Promise.resolve(false) })
  const res = await webCall(moxy, path, { method: path === '/api/uploads' ? 'POST' : 'GET' })
  expect(res.status).toBe(401)
})

it('rejects the header with a reason when the peer lookup fails', async () => {
  const moxy = await startTestMoxy({
    testOrPreviewTailscalePeerLookup: () => Promise.reject(new Error('Socket owner unavailable')),
  })
  const res = await webCall(moxy, '/api/state')
  expect(res.status).toBe(401)
  expect(await res.text()).toContain('Socket owner unavailable')
})

it.each([
  ['is another process', () => Promise.resolve(false)],
  ['cannot be verified', () => Promise.reject(new Error('Socket owner unavailable'))],
])('uses the local bearer when the peer %s', async (_, lookup) => {
  const moxy = await startTestMoxy({ testOrPreviewTailscalePeerLookup: lookup })
  const token = (await readFile(moxy.paths.webToken, 'utf8')).trim()
  const res = await webCall(moxy, '/api/state', { headers: { Authorization: `Bearer ${token}` } })
  expect(res.status).toBe(200)
})

it('requires the separate MCP bearer even with a Tailscale login header', async () => {
  const moxy = await startTestMoxy()
  const res = await fetch(`http://127.0.0.1:${moxy.mcpPort}/mcp`, { headers: { 'Tailscale-User-Login': ALLOWED_LOGIN } })
  expect(res.status).toBe(401)
})

it('accepts only its own HTTPS tailnet origin and matching local HTTP origins', async () => {
  const tailnetHost = 'moxy.tail-example.ts.net'
  const check = writeCheck(async () => tailnetHost)
  const server = await listenOnLoopback(0, async (req, res) => {
    res.writeHead((await check(req)) ? 403 : 200).end()
  })
  onTestFinished(() => server.close())

  const post = (host: string, origin?: string, forwardedHost?: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      const req = request(
        `http://127.0.0.1:${server.port}`,
        {
          method: 'POST',
          headers: {
            Host: host,
            'Content-Type': 'application/json',
            ...(origin ? { Origin: origin } : {}),
            ...(forwardedHost ? { 'X-Forwarded-Host': forwardedHost } : {}),
          },
        },
        res => {
          res.resume()
          res.on('end', () => resolve(res.statusCode))
          res.on('error', reject)
        },
      )
      req.on('error', reject)
      req.end('{}')
    })

  const local = `localhost:${server.port}`
  const wrongPort = `localhost:${server.port + 1}`
  expect(await post(local)).toBe(200)
  expect(await post(local, `http://${local}`)).toBe(200)
  expect(await post(local, `http://${wrongPort}`)).toBe(403)
  expect(await post(tailnetHost, `https://${tailnetHost}`)).toBe(200)
  expect(await post(`${tailnetHost}:443`, `https://${tailnetHost}`)).toBe(200)
  expect(await post(tailnetHost, `http://${tailnetHost}`)).toBe(403)
  expect(await post(tailnetHost, `https://${tailnetHost}:444`)).toBe(403)
  expect(await post('other.tail-example.ts.net', `https://${tailnetHost}`, tailnetHost)).toBe(403)
  expect(await post('other.tail-example.ts.net')).toBe(403)
})
