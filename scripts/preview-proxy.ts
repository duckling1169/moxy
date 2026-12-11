import { createServer, request } from 'node:http'
import type { Socket } from 'node:net'

import type { TailscalePeerLookup } from '../src/platform/tailscale-peer.js'

export function createPreviewProxy(login: string) {
  const sockets = new Map<number, Socket>()
  const remember = (socket: Socket) => {
    if (!socket.connecting) return
    socket.once('connect', () => {
      const port = socket.localPort
      if (!port) return
      sockets.set(port, socket)
      socket.once('close', () => {
        if (sockets.get(port) === socket) sockets.delete(port)
      })
    })
  }
  const lookup: TailscalePeerLookup = peer => {
    const upstream = sockets.get(peer.remotePort ?? 0)
    return Promise.resolve(
      peer.remoteAddress === '127.0.0.1' && !!upstream && !upstream.destroyed && upstream.remotePort === peer.localPort,
    )
  }
  const server = (port: number) =>
    createServer((incoming, outgoing) => {
      const upstream = request(
        {
          host: '127.0.0.1',
          port,
          path: incoming.url,
          method: incoming.method,
          headers: { ...incoming.headers, 'tailscale-user-login': login },
        },
        response => {
          outgoing.writeHead(response.statusCode ?? 502, response.headers)
          response.on('aborted', () => outgoing.destroy())
          response.pipe(outgoing)
        },
      )
      upstream.on('socket', remember)
      upstream.on('error', () => {
        if (!outgoing.headersSent) outgoing.writeHead(502)
        outgoing.end('Preview server unavailable')
      })
      outgoing.on('close', () => upstream.destroy())
      incoming.pipe(upstream)
    })
  return { lookup, server }
}
