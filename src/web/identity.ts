import type { IncomingMessage } from 'node:http'
import type { Socket } from 'node:net'

import { isTailscalePeer, type TailscalePeerLookup } from '../platform/tailscale-peer.js'
import { tailscaleHost } from '../platform/tailscale.js'
import { errorText } from '../shared/errors.js'
import { exec } from '../shared/exec.js'
import { hasBearer, isLoopbackHost } from '../shared/http.js'

export type Identity = { ok: true; login: string; local: boolean } | { ok: false; status: 401 | 403; error: string }

const NO_IDENTITY = 'No Tailscale identity. Open Moxy through its Tailscale Serve address.'

function allowlistedIdentity(login: string, allowedLogins: readonly string[]): Identity {
  if (!allowedLogins.some(allowed => allowed.toLowerCase() === login.toLowerCase())) {
    const error =
      allowedLogins.length === 0
        ? `No Tailscale logins are allowed. Add ${login} to allowedLogins in Moxy's config.json.`
        : `${login} is not allowed. Add it to allowedLogins in Moxy's config.json.`
    return { ok: false, status: 403, error }
  }
  return { ok: true, login, local: false }
}

export function identify(allowedLogins: readonly string[], localToken: string, lookup: TailscalePeerLookup = isTailscalePeer) {
  const peers = new WeakMap<Socket, Promise<boolean>>()
  const trustedPeer = (socket: Socket) => {
    const found = peers.get(socket)
    if (found) return found
    const pending = Promise.resolve().then(() => lookup(socket))
    peers.set(socket, pending)
    return pending
  }
  return async ({ headers, socket }: IncomingMessage): Promise<Identity> => {
    const raw = headers['tailscale-user-login']
    const login = (Array.isArray(raw) ? raw[0] : raw)?.trim()
    let error = NO_IDENTITY
    if (login) {
      try {
        if ((await trustedPeer(socket)) && !socket.destroyed) return allowlistedIdentity(login, allowedLogins)
      } catch (cause) {
        error = `Could not verify the Tailscale TCP peer. ${errorText(cause)}`
      }
    }
    if (isLoopbackHost(headers.host) && hasBearer(headers.authorization, localToken)) return { ok: true, login: 'local', local: true }
    return { ok: false, status: 401, error }
  }
}

export function writeCheck(lookup = () => tailscaleHost(exec, 3000)) {
  let cached: { until: number; host: Promise<string | null> } | undefined
  return async (req: IncomingMessage, contentType = 'application/json'): Promise<string | null> => {
    if (req.method === 'GET' || req.method === 'HEAD') return null
    const type = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
    if (type !== contentType) return `Writes must send Content-Type: ${contentType}`
    const host = req.headers.host?.toLowerCase()
    let expected: string | undefined
    let originRequired = false
    if (host && isLoopbackHost(host)) {
      expected = new URL(`http://${host}`).origin
    } else if (host && /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::443)?$/.test(host)) {
      if (!cached || cached.until <= Date.now()) cached = { until: Date.now() + 30_000, host: lookup() }
      const name = host.replace(/:443$/, '')
      const knownHost = await cached.host
      originRequired = knownHost === null
      if (originRequired || name === knownHost) expected = `https://${name}`
    }
    if (!expected) return 'Host is not a Moxy address'
    const origin = req.headers.origin
    return origin === expected || (!originRequired && origin === undefined) ? null : 'Origin must match the Moxy address'
  }
}
