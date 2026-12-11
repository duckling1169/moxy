import type { IncomingMessage } from 'node:http'

import { z } from 'zod'

import type { PushNotifier } from '../platform/push.js'
import { HttpError } from '../shared/http.js'
import { parseBody } from './learn-routes.js'

const PushDeviceBody = z.object({ endpoint: z.url().max(4096) })
const PushSubscribeBody = z.object({
  subscription: z.object({
    endpoint: z.url().max(4096),
    keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(256) }),
  }),
})

export async function routePush(
  req: IncomingMessage,
  method: string,
  { path, login, local, push }: { path: string; login: string; local: boolean; push: PushNotifier },
) {
  if (local) throw new HttpError(403, 'Notifications require an allowed Tailscale login')
  if (method === 'GET' && path === '/api/push') {
    const endpoint = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('endpoint') ?? undefined
    return push.status(login, endpoint)
  }
  if (method === 'POST' && path === '/api/push/subscribe') {
    const { subscription } = await parseBody(req, PushSubscribeBody)
    await push.subscribe(login, subscription)
    return push.status(login, subscription.endpoint)
  }
  if (method === 'POST' && path === '/api/push/unsubscribe') {
    const { endpoint } = await parseBody(req, PushDeviceBody)
    await push.unsubscribe(login, endpoint)
    return push.status(login, endpoint)
  }
  if (method === 'POST' && path === '/api/push/test') return push.test(login)
  throw new HttpError(404, `no route ${method} ${path}`)
}
