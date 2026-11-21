import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

import { z } from 'zod'

import type { PostedMessage, Snapshot } from '../contracts/api.js'
import { MAX_ATTACHMENTS } from '../contracts/attachments.js'
import { isEngine, ORCHESTRATOR_ENGINES } from '../contracts/engines.js'
import { MoxySettingsBody } from '../contracts/settings.js'
import type { Database } from '../db/database.js'
import { LIMIT_ENGINES } from '../engines/limits/readers.js'
import type { Limits } from '../engines/limits/service.js'
import type { ModelCatalog } from '../engines/models.js'
import type { OrchestratorLoop } from '../orchestrator/loop.js'
import { userMessage } from '../orchestrator/store.js'
import type { ConversationStore } from '../orchestrator/store.js'
import type { PushNotifier } from '../platform/push.js'
import { errorText } from '../shared/errors.js'
import { HttpError, listenOnLoopback, readJsonBody, sendJson } from '../shared/http.js'
import type { LoopbackServer } from '../shared/http.js'
import type { Settings } from '../shared/settings.js'
import type { Tasks } from '../tasks/service.js'
import type { Workers } from '../workers/service.js'
import type { Identity } from './identity.js'
import { identify, writeCheck } from './identity.js'
import { routeError } from './route-error.js'
import { serveStatic } from './static.js'
import { UPLOAD_ID, UPLOAD_TYPE, Uploads } from './uploads.js'

export const DEFAULT_WEB_PORT = 18798
const HEARTBEAT_MS = 25_000
const SNAPSHOT_DELAY_MS = 50

export type WebServerOptions = {
  conversation: ConversationStore
  loop: Pick<OrchestratorLoop, 'wake' | 'stop' | 'sendNow'>
  tasks: Pick<Tasks, 'list' | 'get'>
  workers: Pick<Workers, 'list' | 'detail' | 'changes' | 'activity' | 'message' | 'stop'>
  database: Pick<Database, 'revision' | 'onChange'>
  allowedLogins: readonly string[]
  token: string
  port: number
  host: string
  staticDir: string
  uploadsDir: string
  limits: Limits
  models: Pick<ModelCatalog, 'get'>
  settings: Settings
  push: PushNotifier
  shutdown: () => void
}

const MessageBody = z
  .object({
    text: z.string().trim().default(''),
    id: z.string().min(1).optional(),
    attachments: z
      .array(z.string().regex(UPLOAD_ID, 'Invalid attachment ID'))
      .max(MAX_ATTACHMENTS, `Attach up to ${MAX_ATTACHMENTS} files`)
      .default([]),
  })
  .refine(message => message.text.length > 0 || message.attachments.length > 0, { path: ['text'], message: 'text is required' })
const ChoiceBody = z.object({
  engine: z.enum(ORCHESTRATOR_ENGINES),
  model: z.string().min(1).nullable(),
  effort: z.string().min(1).nullable(),
})
const RetryBody = z.object({ turnId: z.number().int(), settings: ChoiceBody.optional() })
const WorkerMessageBody = z.object({ text: z.string().trim().min(1, 'text is required') })
const PushDeviceBody = z.object({ endpoint: z.string().url().max(4096) })
const PushSubscribeBody = z.object({
  subscription: z.object({
    endpoint: z.string().url().max(4096),
    keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(256) }),
  }),
})

async function body<T>(req: IncomingMessage, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse((await readJsonBody(req)) ?? {})
  if (!parsed.success)
    throw new HttpError(400, parsed.error.issues.map(issue => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; '))
  return parsed.data
}

export async function startWebServer(options: WebServerOptions): Promise<LoopbackServer> {
  const { conversation, loop, tasks, workers, database, limits, models, settings, push } = options
  const streams = new Map<ServerResponse, string>()
  const uploads = new Uploads(options.uploadsDir)
  const referenced = new Set<string>()
  for (const entry of conversation.conversation()) {
    if (entry.role === 'user') for (const attachment of entry.attachments ?? []) referenced.add(attachment.id)
  }
  await uploads.initialize(referenced)
  const checkWrite = writeCheck()
  let revision = database.revision

  const snapshot = (login: string): Snapshot => {
    const orchestrator = conversation.orchestrator()
    return {
      revision,
      login,
      host: options.host,
      orchestrator: { engine: orchestrator.engine, model: orchestrator.model, effort: orchestrator.effort },
      settings: settings.current(),
      limits: limits.snapshot(),
      conversation: conversation.conversation(),
      tasks: tasks.list(),
      workers: workers.list(),
    }
  }

  let pending: NodeJS.Timeout | null = null
  const publish = () => {
    revision++
    if (pending || streams.size === 0) return
    pending = setTimeout(() => {
      pending = null
      for (const [res, login] of streams) res.write(`event: state\ndata: ${JSON.stringify(snapshot(login))}\n\n`)
    }, SNAPSHOT_DELAY_MS)
  }
  const unsubscribe = database.onChange(publish)
  limits.on('change', publish)
  settings.on('change', publish)

  const openStream = (res: ServerResponse, login: string): void => {
    const first = JSON.stringify(snapshot(login))
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
    res.write(`retry: 1000\n\nevent: state\ndata: ${first}\n\n`)
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS)
    streams.set(res, login)
    res.on('close', () => {
      clearInterval(heartbeat)
      streams.delete(res)
    })
  }

  const postMessage = async (req: IncomingMessage): Promise<PostedMessage> => {
    const { text, id, attachments } = await body(req, MessageBody)
    const result = await uploads.attach(attachments, files => {
      const item = userMessage(text, id ?? randomUUID(), files)
      return { source: item.source, received: conversation.receive(item) }
    })
    if (result.received) loop.wake()
    return result
  }

  const route = async (
    req: IncomingMessage,
    res: ServerResponse,
    { login, local }: Extract<Identity, { ok: true }>,
    path: string,
  ): Promise<unknown> => {
    const method = req.method ?? 'GET'
    if (method === 'GET' && path === '/api/events') return openStream(res, login)
    if (method === 'GET' && path === '/api/state') return snapshot(login)
    if (method === 'POST' && path === '/api/shutdown') {
      if (!local) throw new HttpError(403, 'Moxy can be stopped only from its own machine')
      setImmediate(options.shutdown)
      return { pid: process.pid }
    }
    if (path === '/api/push' || path.startsWith('/api/push/')) {
      if (local) throw new HttpError(403, 'Notifications require an allowed Tailscale login')
      if (method === 'GET' && path === '/api/push') {
        const endpoint = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('endpoint') ?? undefined
        return push.status(login, endpoint)
      }
      if (method === 'POST' && path === '/api/push/subscribe') {
        const { subscription } = await body(req, PushSubscribeBody)
        await push.subscribe(login, subscription)
        return push.status(login, subscription.endpoint)
      }
      if (method === 'POST' && path === '/api/push/unsubscribe') {
        const { endpoint } = await body(req, PushDeviceBody)
        await push.unsubscribe(login, endpoint)
        return push.status(login, endpoint)
      }
      if (method === 'POST' && path === '/api/push/test') return push.test(login)
    }
    if (method === 'POST' && path === '/api/settings') return settings.update(await body(req, MoxySettingsBody))
    const modelRoute = /^\/api\/models\/([\w-]+)$/.exec(path)
    if (method === 'GET' && modelRoute) {
      const engine = modelRoute[1]!
      if (!isEngine(engine)) throw new HttpError(400, `unknown engine ${engine}`)
      return models.get(engine)
    }
    const limitsRoute = /^\/api\/limits\/([\w-]+)\/refresh$/.exec(path)
    if (method === 'POST' && limitsRoute) {
      const engine = LIMIT_ENGINES.find(engine => engine === limitsRoute[1])
      if (!engine) throw new HttpError(400, `limits are not supported for ${limitsRoute[1]}`)
      return limits.refresh([engine])
    }
    if (method === 'POST' && path === '/api/messages') return postMessage(req)
    if (method === 'POST' && path === '/api/uploads') return uploads.save(req)
    const upload = /^\/api\/uploads\/([\da-f-]+)$/.exec(path)?.[1]
    if (method === 'GET' && upload) {
      const attachment = await uploads.get(upload)
      if (!attachment) throw new HttpError(404, 'Attachment not found')
      return uploads.serve(res, attachment)
    }
    if (method === 'POST' && path === '/api/orchestrator/stop') return { stopped: await loop.stop() }
    if (method === 'POST' && path === '/api/orchestrator/send-now') return { stopped: await loop.sendNow() }
    if (method === 'POST' && path === '/api/orchestrator/retry') {
      const retry = await body(req, RetryBody)
      const turn = conversation.retryTurn(retry.turnId, retry.settings)
      loop.wake()
      return turn
    }
    if (method === 'POST' && path === '/api/orchestrator/settings') return conversation.configure(await body(req, ChoiceBody))

    const task = /^\/api\/tasks\/([\w-]+)$/.exec(path)
    if (task && method === 'GET') return tasks.get(task[1] as string)
    const worker = /^\/api\/workers\/([\w-]+)(?:\/(changes|activity|message|stop))?$/.exec(path)
    if (worker) {
      const [, id = '', action] = worker
      if (method === 'GET' && !action) return workers.detail(id)
      if (method === 'GET' && action === 'changes') return workers.changes(id)
      if (method === 'GET' && action === 'activity') return workers.activity(id)
      if (method === 'POST' && action === 'message') return workers.message(id, (await body(req, WorkerMessageBody)).text)
      if (method === 'POST' && action === 'stop') return workers.stop(id)
    }
    throw new HttpError(404, `no route ${method} ${path}`)
  }

  const server = await listenOnLoopback(options.port, async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (req.method === 'GET' && path === '/health') return sendJson(res, 200, { ok: true, app: 'moxy' })
    const who = identify(req.headers, options.allowedLogins, options.token)
    if (!who.ok) return sendJson(res, who.status, { error: who.error })
    const isUpload = req.method === 'POST' && path === '/api/uploads'
    const refused = await checkWrite(req, isUpload ? UPLOAD_TYPE : undefined)
    if (refused) return sendJson(res, 403, { error: refused })
    if (!path.startsWith('/api/')) {
      if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, options.staticDir)
      return sendJson(res, 404, { error: 'not found' })
    }
    try {
      const result = await route(req, res, who, path)
      if (!res.headersSent) sendJson(res, 200, result ?? null)
    } catch (error) {
      const failure = routeError(error, path)
      if (!failure) console.error(`Moxy web ${req.method} ${path}: ${errorText(error)}`)
      if (res.headersSent) return void res.destroy()
      if (!req.complete) {
        if (failure?.status === 408) res.setHeader('Connection', 'close')
        req.resume()
      }
      sendJson(res, failure?.status ?? 500, { error: failure?.message ?? 'internal error' })
    }
  })
  return {
    port: server.port,
    close: async () => {
      unsubscribe()
      limits.off('change', publish)
      settings.off('change', publish)
      if (pending) clearTimeout(pending)
      for (const res of streams.keys()) res.end()
      await server.close()
    },
  }
}
