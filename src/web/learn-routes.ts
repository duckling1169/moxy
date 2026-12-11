import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

import { z } from 'zod'

import type { OrchestratorTurn, PostedMessage } from '../contracts/api.js'
import { MAX_ATTACHMENTS } from '../contracts/attachments.js'
import { ORCHESTRATOR_ENGINES } from '../contracts/engines.js'
import type { LearnScope } from '../contracts/learn.js'
import { MENTION_KINDS } from '../contracts/mentions.js'
import type { LearnService } from '../learn/service.js'
import { HttpError, readJsonBody } from '../shared/http.js'
import { UPLOAD_ID } from './uploads.js'
import type { Uploads } from './uploads.js'

const LEARN_CHAT_ROUTE = /^\/api\/learn\/chats\/([\w-]{1,64})(?:\/(messages|stop|retry))?$/

const messageFields = {
  text: z.string().trim().default(''),
  id: z.string().min(1).optional(),
  attachments: z
    .array(z.string().regex(UPLOAD_ID, 'Invalid attachment ID'))
    .max(MAX_ATTACHMENTS, `Attach up to ${MAX_ATTACHMENTS} files`)
    .default([]),
}

const MessageBody = z
  .object(messageFields)
  .refine(message => message.text.length > 0 || message.attachments.length > 0, { path: ['text'], message: 'text is required' })

export const UserMessageBody = z
  .object({
    ...messageFields,
    mentions: z
      .array(z.object({ kind: z.enum(MENTION_KINDS), id: z.string().min(1).max(1000) }))
      .max(20)
      .default([]),
  })
  .refine(message => message.text.length > 0 || message.attachments.length > 0 || message.mentions.length > 0, {
    path: ['text'],
    message: 'text is required',
  })

export const ChoiceBody = z.object({
  engine: z.enum(ORCHESTRATOR_ENGINES),
  model: z.string().min(1).nullable(),
  effort: z.string().min(1).nullable(),
})

export const RetryBody = z.object({ turnId: z.number().int(), settings: ChoiceBody.optional() })

export async function parseBody<T>(req: IncomingMessage, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse((await readJsonBody(req)) ?? {})
  if (!parsed.success)
    throw new HttpError(400, parsed.error.issues.map(issue => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; '))
  return parsed.data
}

function toLearnScope(param: string): LearnScope {
  return param === 'home' ? 'home' : `topic:${param}`
}

function toOrchestratorTurn(turn: OrchestratorTurn): OrchestratorTurn {
  return {
    id: turn.id,
    engine: turn.engine,
    model: turn.model,
    effort: turn.effort,
    status: turn.status,
    output: turn.output,
    error: turn.error,
    startedAt: turn.startedAt,
    endedAt: turn.endedAt,
    retried: turn.retried,
    recovery: turn.recovery,
  }
}

export async function routeLearn(
  req: IncomingMessage,
  { method, path, learn, uploads }: { method: string; path: string; learn: LearnService; uploads: Uploads },
): Promise<unknown> {
  const match = LEARN_CHAT_ROUTE.exec(path)
  if (!match?.[1]) throw new HttpError(404, `no route ${method} ${path}`)
  const scope = toLearnScope(match[1])
  const action = match[2] ?? ''
  switch (`${method} ${action}`) {
    case 'GET ':
      return learn.chat(scope)
    case 'POST messages': {
      const { text, id, attachments } = await parseBody(req, MessageBody)
      const clientId = id ?? randomUUID()
      const posted: PostedMessage = await uploads.attach(attachments, files => {
        const { source, received } = learn.sendMessage(scope, { text, id: clientId, attachments: files })
        return { source, received }
      })
      return posted
    }
    case 'POST stop':
      return { stopped: await learn.stop(scope) }
    case 'POST retry': {
      const retry = await parseBody(req, RetryBody)
      return toOrchestratorTurn(learn.retry(scope, retry.turnId, retry.settings))
    }
    default:
      throw new HttpError(404, `no route ${method} ${path}`)
  }
}
