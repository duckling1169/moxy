import type { IncomingMessage, ServerResponse } from 'node:http'

import { errorText } from '../shared/errors.js'
import { HttpError, sendJson } from '../shared/http.js'

const NOT_FOUND_ROUTES: readonly [string, RegExp][] = [
  ['/api/tasks/', /^unknown task [\w-]+$/],
  ['/api/workers/', /^unknown worker [\w-]+$/],
  ['/api/orchestrator/retry', /^unknown orchestrator turn -?\d+$/],
  ['/api/learn/', /^unknown learn (?:topic [\w-]+|turn -?\d+)$/],
]

const BAD_REQUEST_PATTERNS: readonly RegExp[] = [
  /^orchestrator turn -?\d+ is (?:already retried|in_progress|completed|cancelled); only a failed turn can be retried$/,
  /^learn turn -?\d+ is (?:already retried|in_progress|completed|cancelled); only a failed turn can be retried$/,
  /^A turn is already in progress for this chat; wait for it or stop it first\.$/,
  /^worker [\w-]+ is still (?:finishing its last turn|working; wait for it or stop it first)$/,
  /^No skill called [a-z0-9-]+$/,
  /^Cannot mention (?:task|repo|engine) /,
  /^invalid (?:conversation|task|worker) cursor$/,
  /^offset must be a character boundary within the note body$/,
  /^revision is required when reading from a positive offset$/,
]

const PUSH_ERRORS = new Set(['Invalid push subscription', 'This push subscription belongs to another login', 'Push device limit reached'])

function routeError(error: unknown, path: string): HttpError | undefined {
  if (error instanceof HttpError) return error.status < 500 ? error : undefined
  if (!(error instanceof Error)) return
  const message = error.message
  if (NOT_FOUND_ROUTES.some(([prefix, pattern]) => path.startsWith(prefix) && pattern.test(message))) {
    return new HttpError(404, message)
  }
  if (BAD_REQUEST_PATTERNS.some(pattern => pattern.test(message)) || (path === '/api/push/subscribe' && PUSH_ERRORS.has(message))) {
    return new HttpError(400, message)
  }
}

export function sendRouteFailure(req: IncomingMessage, res: ServerResponse, { path, error }: { path: string; error: unknown }): void {
  const failure = routeError(error, path)
  if (!failure) console.error(`Moxy web ${req.method} ${path}: ${errorText(error)}`)
  if (res.headersSent) return void res.destroy()
  if (!req.complete) {
    if (failure?.status === 408) res.setHeader('Connection', 'close')
    req.resume()
  }
  sendJson(res, failure?.status ?? 500, { error: failure?.message ?? 'internal error' })
}
