import type { IncomingMessage } from 'node:http'

import { HttpError } from '../shared/http.js'
import type { Tasks } from '../tasks/service.js'

function parseInteger(value: string, field: string, min: number): number {
  const parsed = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < min) {
    throw new HttpError(400, `${field} must be an integer of at least ${min}`)
  }
  return parsed
}

export function routeTask(req: IncomingMessage, path: string, tasks: Pick<Tasks, 'get' | 'getNote' | 'listNotes'>): unknown {
  const match = /^\/api\/tasks\/([\w-]+)(?:\/(notes)(?:\/(\d+))?)?$/.exec(path)
  const taskId = match?.[1]
  if (!taskId) throw new HttpError(404, `no route GET ${path}`)
  const [, , notes, noteId] = match
  if (!notes) return tasks.get(taskId)
  const params = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams
  const rawOffset = params.get('offset')
  const offset = rawOffset === null ? undefined : parseInteger(rawOffset, 'offset', 0)
  if (noteId === undefined) return tasks.listNotes(taskId, offset)
  const revision = params.get('revision')
  const result = tasks.getNote(taskId, {
    id: parseInteger(noteId, 'note id', 1),
    revision: revision === null ? undefined : parseInteger(revision, 'revision', 1),
    offset,
  })
  if (!result) throw new HttpError(404, `unknown note ${noteId} for task ${taskId}`)
  return result
}
