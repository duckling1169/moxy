import type { EventAction } from '../contracts/api.js'
import type { NoteLinks, NoteMeta, NoteRead, NoteReference, NoteSummary, RecallPage } from '../contracts/recall.js'
import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'
import { runningTurnId } from './running-turn.js'
import { hasLink, linksFor, NOTE_PROJECT, NOTE_REPO, NOTE_TASK, replaceLinks } from './links.js'
import { pageBounds, pageOf } from './page.js'
import type { PageInput } from './page.js'

type NoteScope = PageInput & { taskId?: string; projectId?: number; repo?: string; includeDeleted?: boolean }
type NoteSearch = NoteScope & { query: string }
type NoteCreate = Partial<NoteLinks> & { title: string; body: string }
type NoteUpdate = Partial<NoteCreate> & { id: number }
type NoteRevision = { id: number; revision: number }
type NoteHistory = PageInput & { id: number }
type NoteReadInput = NoteHistory & { revision?: number }

const EXCERPT_LIMIT = 300
const BODY_PAGE_LIMIT = 4000
const TITLE_LIMIT = 160
const VERSION_SELECT = `SELECT n.id, n.created_at, n.source_kind, n.source_ref, v.revision, v.title, v.body,
  v.at AS updated_at, v.deleted_at, v.links FROM note_versions v JOIN notes n ON n.id = v.note_id`

export class Notes {
  constructor(private readonly database: Database) {}

  list(input: NoteScope = {}): RecallPage<NoteSummary> {
    return this.find(input, [])
  }

  search({ query, ...scope }: NoteSearch): RecallPage<NoteSummary> {
    const terms = query.trim().split(/\s+/).filter(Boolean)
    if (!terms.length) throw new Error('query must contain a word')
    return this.find(scope, terms)
  }

  listForTask(taskId: string, offset = 0): RecallPage<NoteReference> {
    const [limit] = pageBounds({ offset })
    const where = `WHERE deleted_at IS NULL AND ${hasLink(NOTE_TASK, 'notes.id')}`
    const total = Number(this.database.prepare(`SELECT count(*) AS total FROM notes ${where}`).get(taskId)?.total)
    const refs = this.database
      .prepare(`SELECT id, title, revision FROM notes ${where} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(taskId, limit, offset)
      .map(row => ({ id: Number(row.id), title: String(row.title), revision: Number(row.revision) }))
    return pageOf(refs, total, offset)
  }

  read(input: NoteReadInput): NoteRead {
    requireReadRevision(input)
    const row = this.version(input)
    if (!row) throw new Error(`note ${input.id} revision not found`)
    return readPage(row, input.offset)
  }

  getForTask(taskId: string, input: NoteReadInput): NoteRead | null {
    requireReadRevision(input)
    const current = this.database
      .prepare(`SELECT id FROM notes WHERE id = ? AND deleted_at IS NULL AND ${hasLink(NOTE_TASK, 'notes.id')}`)
      .get(input.id, taskId)
    if (!current) return null
    const row = this.version(input)
    if (!row || row.deleted_at || !savedLinks(row).taskIds.includes(taskId)) return null
    return readPage(row, input.offset)
  }

  history(input: NoteHistory): RecallPage<NoteMeta> {
    const [limit, offset] = pageBounds(input)
    const current = this.current(input.id)
    const rows = this.database
      .prepare(`${VERSION_SELECT} WHERE v.note_id = ? ORDER BY v.revision DESC LIMIT ? OFFSET ?`)
      .all(input.id, limit, offset) as Row[]
    return pageOf(
      rows.map(row => metadata(row, savedLinks(row))),
      Number(current.revision),
      offset,
    )
  }

  create(input: NoteCreate): NoteMeta {
    return this.database.transaction(() => this.createInTransaction(input))
  }

  createInTransaction(input: NoteCreate, taskId?: string): NoteMeta {
    validateBody(input.body)
    const title = validateTitle(input.title)
    const at = now()
    const result = this.database
      .prepare('INSERT INTO notes (title, body, revision, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
      .run(title, input.body, at, at)
    return this.snapshot(Number(result.lastInsertRowid), { action: 'added', links: input, taskId })
  }

  update(input: NoteUpdate): NoteMeta {
    return this.database.transaction(() => {
      const current = this.active(input.id)
      const title = input.title === undefined ? String(current.title) : validateTitle(input.title)
      const body = input.body ?? String(current.body)
      if (input.body !== undefined) validateBody(body)
      return this.write(input.id, { action: 'updated', title, body, links: input, deletedAt: null })
    })
  }

  delete(id: number): NoteMeta {
    return this.database.transaction(() => {
      const current = this.active(id)
      return this.write(id, { action: 'deleted', title: String(current.title), body: String(current.body), deletedAt: now() })
    })
  }

  restore(input: NoteRevision): NoteMeta {
    return this.database.transaction(() => {
      const row = this.version(input)
      if (!row) throw new Error(`note ${input.id} revision ${input.revision} not found`)
      return this.write(input.id, {
        action: 'restored',
        title: String(row.title),
        body: String(row.body),
        links: savedLinks(row),
        deletedAt: null,
      })
    })
  }

  private find(scope: NoteScope, terms: string[]): RecallPage<NoteSummary> {
    const [limit, offset] = pageBounds(scope)
    const { where, values } = noteFilters(scope, terms)
    const total = Number(this.database.prepare(`SELECT count(*) AS total FROM notes${where}`).get(...values)?.total)
    const rows = this.database
      .prepare(`SELECT * FROM notes${where} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...values, limit, offset) as Row[]
    const items = rows.map(row => {
      const excerpt = terms.length ? matchExcerpt(row, terms) : ''
      return { ...metadata(row, this.links(Number(row.id))), excerpt, excerptCharacters: excerpt.length }
    })
    return pageOf(items, total, offset)
  }

  private current(id: number): Row {
    const row = this.database.prepare('SELECT * FROM notes WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new Error(`note ${id} not found`)
    return row
  }

  private active(id: number): Row {
    const row = this.current(id)
    if (row.deleted_at !== null) throw new Error(`note ${id} is deleted`)
    return row
  }

  private version({ id, revision }: NoteReadInput): Row | undefined {
    return this.database
      .prepare(`${VERSION_SELECT} WHERE n.id = ? AND (v.revision = ? OR (? IS NULL AND v.revision = n.revision AND n.deleted_at IS NULL))`)
      .get(id, revision ?? null, revision ?? null) as Row | undefined
  }

  private links(id: number): NoteLinks {
    return {
      taskIds: linksFor(this.database, NOTE_TASK, id),
      projectIds: linksFor(this.database, NOTE_PROJECT, id),
      repos: linksFor(this.database, NOTE_REPO, id),
    }
  }

  private write(
    id: number,
    input: { action: EventAction; title: string; body: string; deletedAt: string | null; links?: Partial<NoteLinks> },
  ): NoteMeta {
    this.database
      .prepare('UPDATE notes SET title = ?, body = ?, updated_at = ?, deleted_at = ?, revision = revision + 1 WHERE id = ?')
      .run(input.title, input.body, input.deletedAt ?? now(), input.deletedAt, id)
    return this.snapshot(id, { action: input.action, links: input.links })
  }

  private snapshot(id: number, change: { action: EventAction; links?: Partial<NoteLinks>; taskId?: string }): NoteMeta {
    const links = change.links ?? {}
    if (links.taskIds !== undefined) replaceLinks(this.database, NOTE_TASK, { id, values: links.taskIds })
    if (links.projectIds !== undefined) replaceLinks(this.database, NOTE_PROJECT, { id, values: links.projectIds })
    if (links.repos !== undefined) replaceLinks(this.database, NOTE_REPO, { id, values: links.repos })
    const currentLinks = this.links(id)
    this.database
      .prepare('INSERT INTO note_versions SELECT id, revision, title, body, updated_at, deleted_at, ? FROM notes WHERE id = ?')
      .run(JSON.stringify(currentLinks), id)
    const meta = metadata(this.current(id), currentLinks)
    this.database
      .prepare(
        `INSERT INTO note_events (action, note_id, name, revision, at, task_id, orchestrator_turn_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(change.action, id, meta.title, meta.revision, now(), change.taskId ?? null, runningTurnId(this.database))
    return meta
  }
}

function noteFilters(scope: NoteScope, terms: string[]): { where: string; values: (string | number)[] } {
  const filters: string[] = scope.includeDeleted ? [] : ['deleted_at IS NULL']
  const values: (string | number)[] = []
  for (const [link, value] of [
    [NOTE_TASK, scope.taskId],
    [NOTE_PROJECT, scope.projectId],
    [NOTE_REPO, scope.repo],
  ] as const) {
    if (value === undefined) continue
    filters.push(hasLink(link, 'notes.id'))
    values.push(value)
  }
  for (const term of terms) {
    filters.push('instr(lower(title || char(10) || body), lower(?)) > 0')
    values.push(term)
  }
  return { where: filters.length ? ` WHERE ${filters.join(' AND ')}` : '', values }
}

function validateTitle(title: string): string {
  const text = title.trim()
  if (!text) throw new Error('title is required')
  if (text.length > TITLE_LIMIT) throw new Error(`title must be at most ${TITLE_LIMIT} characters`)
  return text
}

function validateBody(body: string): void {
  if (!body.trim()) throw new Error('body is required')
}

function savedLinks(row: Row): NoteLinks {
  return JSON.parse(String(row.links)) as NoteLinks
}

function metadata(row: Row, links: NoteLinks): NoteMeta {
  return {
    ...links,
    id: Number(row.id),
    title: String(row.title),
    revision: Number(row.revision),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at === null ? null : String(row.deleted_at),
    source: row.source_kind === null ? null : { kind: String(row.source_kind), ref: String(row.source_ref) },
    bodyLength: String(row.body).length,
  }
}

function readPage(row: Row, offset = 0): NoteRead {
  const text = String(row.body)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length || isLowSurrogate(text, offset)) {
    throw new Error('offset must be a character boundary within the note body')
  }
  const end = safeEnd(text, Math.min(text.length, offset + BODY_PAGE_LIMIT))
  const body = text.slice(offset, end)
  return { ...metadata(row, savedLinks(row)), body, returnedCharacters: body.length, nextOffset: end < text.length ? end : null }
}

function requireReadRevision(input: NoteReadInput): void {
  if ((input.offset ?? 0) > 0 && input.revision === undefined) throw new Error('revision is required when reading from a positive offset')
}

function matchExcerpt(row: Row, terms: string[]): string {
  const body = String(row.body)
  const lower = body.toLowerCase()
  const hits = terms.map(term => lower.indexOf(term.toLowerCase())).filter(index => index >= 0)
  return hits.length ? makeExcerpt(body, Math.min(...hits)) : makeExcerpt(String(row.title), 0)
}

function makeExcerpt(body: string, anchor: number): string {
  if (body.length <= EXCERPT_LIMIT) return body
  const start = safeEnd(body, Math.min(Math.max(0, anchor - 100), body.length - EXCERPT_LIMIT))
  const end = safeEnd(body, start + EXCERPT_LIMIT)
  return body.slice(start, end)
}

function safeEnd(text: string, end: number): number {
  return isLowSurrogate(text, end) ? end - 1 : end
}

function isLowSurrogate(text: string, offset: number): boolean {
  const code = text.charCodeAt(offset)
  return code >= 0xdc00 && code <= 0xdfff
}
