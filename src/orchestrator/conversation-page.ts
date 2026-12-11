import type { ConversationPage, MemoryAction, Message, OrchestratorTurn, PreferenceEvent, Recovery } from '../contracts/api.js'
import type { Engine } from '../contracts/engines.js'
import { compareMessages } from '../contracts/state-delta.js'
import type { Database } from '../db/database.js'
import { numberOrNull, turnFields } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import type { InboxItem } from './store.js'

const DEFAULT_CONVERSATION_PAGE_SIZE = 50
const MAX_CONVERSATION_PAGE_SIZE = 200

type CursorParts = { sortAt: string; kind: 'event' | 'user' | 'turn'; id: number }

function parseConversationCursor(cursor: string): CursorParts | null {
  const parts = cursor.split('|')
  if (parts.length !== 3) return null
  const [sortAt, kind, rawId] = parts
  if (!sortAt || (kind !== 'event' && kind !== 'user' && kind !== 'turn') || !rawId) return null
  const id = Number(rawId)
  if (!Number.isInteger(id) || id < 0) return null
  return { sortAt, kind, id }
}

function loadSelectedEntries(database: Database, selected: readonly Row[]): Message[] {
  const userIds: number[] = []
  const turnIds: number[] = []
  const eventIds: number[] = []
  const idsByKind: Record<string, number[]> = { user: userIds, turn: turnIds, event: eventIds }
  for (const row of selected) idsByKind[String(row.kind)]?.push(Number(row.id))
  const entries: Message[] = preferenceEvents(database, eventIds)
  if (userIds.length > 0) {
    const placeholders = userIds.map(() => '?').join(', ')
    const rows = database.prepare(`SELECT * FROM inbox WHERE id IN (${placeholders})`).all(...userIds) as Row[]
    for (const row of rows) entries.push(toUserMessage(row))
  }
  if (turnIds.length > 0) {
    const placeholders = turnIds.map(() => '?').join(', ')
    const rows = database.prepare(`SELECT * FROM orchestrator_turns WHERE id IN (${placeholders})`).all(...turnIds) as Row[]
    for (const row of rows) entries.push({ role: 'orchestrator', turn: toOrchestratorTurn(row) })
  }
  return entries.sort(compareMessages)
}

export function queryConversationPage(database: Database, options: { limit?: number; before?: string } = {}): ConversationPage {
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_CONVERSATION_PAGE_SIZE, MAX_CONVERSATION_PAGE_SIZE))
  const parsed = options.before ? parseConversationCursor(options.before) : null
  if (options.before && !parsed) throw new Error('invalid conversation cursor')

  const base = `
    SELECT kind, id, sort_at FROM (
      SELECT 'user' AS kind, id, received_at AS sort_at FROM inbox WHERE kind = 'user_message'
      UNION ALL
      SELECT 'turn' AS kind, id, COALESCE(ended_at, started_at) AS sort_at FROM orchestrator_turns
      UNION ALL
      SELECT 'event' AS kind, id, at AS sort_at FROM memory_events WHERE kind = 'preference'
    )`
  const rows = (
    parsed
      ? database
          .prepare(`${base} WHERE (sort_at, kind, id) < (?, ?, ?) ORDER BY sort_at DESC, kind DESC, id DESC LIMIT ?`)
          .all(parsed.sortAt, parsed.kind, parsed.id, limit + 1)
      : database.prepare(`${base} ORDER BY sort_at DESC, kind DESC, id DESC LIMIT ?`).all(limit + 1)
  ) as Row[]

  const hasMore = rows.length > limit
  const selected = hasMore ? rows.slice(0, limit) : rows
  const entries = loadSelectedEntries(database, selected)
  const oldest = hasMore ? selected.at(-1) : undefined
  const cursor = oldest ? `${String(oldest.sort_at)}|${String(oldest.kind)}|${Number(oldest.id)}` : null
  return { entries, cursor }
}

export function preferenceEvents(database: Database, ids?: readonly number[]): PreferenceEvent[] {
  if (ids?.length === 0) return []
  const filter = ids ? ` AND e.id IN (${ids.map(() => '?').join(', ')})` : ''
  const rows = database
    .prepare(
      `SELECT e.id, e.action, e.item_id, e.name, e.revision, e.at, v.body FROM memory_events e
      JOIN preference_versions v ON v.preference_id = e.item_id AND v.revision = e.revision
      WHERE e.kind = 'preference'${filter} ORDER BY e.id`,
    )
    .all(...(ids ?? [])) as Row[]
  return rows.map(row => ({
    role: 'event',
    id: Number(row.id),
    action: String(row.action) as MemoryAction,
    preferenceId: Number(row.item_id),
    name: String(row.name),
    revision: Number(row.revision),
    text: String(row.body),
    at: String(row.at),
  }))
}

function toUserMessage(row: Row): Message {
  const body = JSON.parse(String(row.body)) as Extract<InboxItem, { kind: 'user_message' }>['body']
  return {
    role: 'user',
    inboxId: Number(row.id),
    source: String(row.source),
    text: body.text,
    attachments: body.attachments,
    skills: body.skills,
    mentions: body.mentions,
    at: String(row.received_at),
    orchestratorTurnId: numberOrNull(row, 'orchestrator_turn_id'),
  }
}

export function toOrchestratorTurn(row: Row): OrchestratorTurn {
  return {
    ...turnFields(row),
    progress: JSON.parse(String(row.progress_json)) as string[],
    attachments: JSON.parse(String(row.attachments_json)) as NonNullable<OrchestratorTurn['attachments']>,
    id: Number(row.id),
    engine: String(row.engine) as Engine,
    retried: row.retried_at !== null,
    suggestion: typeof row.suggestion === 'string' ? row.suggestion : null,
    recovery: row.recovery === null || row.recovery === undefined ? null : (JSON.parse(String(row.recovery)) as Recovery),
  }
}
