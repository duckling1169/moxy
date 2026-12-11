import type { EventAction } from '../contracts/api.js'
import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'
import { runningTurnId } from './running-turn.js'
import { pageBounds, pageOf } from './page.js'
import type { PageInput } from './page.js'

export type Preference = { id: number; title: string; body: string; loadOnStartup: boolean; createdAt: string; updatedAt: string }
export type PreferenceSummary = Pick<Preference, 'id' | 'title' | 'loadOnStartup'>
export type PreferenceChange = {
  id?: number
  title?: string
  body?: string
  loadOnStartup?: boolean
  remove?: boolean
}

type PreferenceRevision = { id: number; revision: number }

export const PREFERENCE_LIMITS = { title: 120, body: 4000 } as const

const SEARCH_LIMIT = 10

export class Preferences {
  constructor(private readonly database: Database) {}

  all(): Preference[] {
    return (this.database.prepare('SELECT * FROM preferences ORDER BY id').all() as Row[]).map(toPreference)
  }

  list(): PreferenceSummary[] {
    return this.all().map(({ id, title, loadOnStartup }) => ({ id, title, loadOnStartup }))
  }

  get(id: number, revision?: number): Preference {
    if (revision !== undefined) {
      const row = this.version({ id, revision })
      return toPreference({ ...row, id, updated_at: String(row.at) })
    }
    const row = this.database.prepare('SELECT * FROM preferences WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new Error(`preference ${id} not found`)
    return toPreference(row)
  }

  search(query: string): Preference[] {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) throw new Error('query must contain a word')
    return this.all()
      .filter(entry => {
        const text = `${entry.title}\n${entry.body}`.toLowerCase()
        return terms.every(term => text.includes(term))
      })
      .slice(0, SEARCH_LIMIT)
  }

  history(input: PageInput & { id: number }) {
    const [limit, offset] = pageBounds(input)
    const rows = this.database
      .prepare('SELECT * FROM preference_versions WHERE preference_id = ? ORDER BY revision DESC LIMIT ? OFFSET ?')
      .all(input.id, limit, offset) as Row[]
    return pageOf(rows.map(versionSummary), this.lastRevision(input.id), offset)
  }

  restore({ id, revision }: PreferenceRevision): Preference {
    return this.database.transaction(() => {
      const row = this.version({ id, revision })
      this.database
        .prepare(
          `INSERT INTO preferences (id, title, body, load_on_startup, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body,
            load_on_startup = excluded.load_on_startup, updated_at = excluded.updated_at`,
        )
        .run(id, String(row.title), String(row.body), Number(row.load_on_startup), String(row.created_at), now())
      return this.record(this.get(id), 'restored')
    })
  }

  update(change: PreferenceChange): Preference | { id: number; removed: true } {
    return this.database.transaction(() => {
      if (change.id === undefined) return this.create(change)
      const current = this.get(change.id)
      if (change.remove) {
        this.record({ ...current, updatedAt: now() }, 'deleted')
        this.database.prepare('DELETE FROM preferences WHERE id = ?').run(current.id)
        return { id: current.id, removed: true as const }
      }
      const next = {
        title: check('title', change.title ?? current.title),
        body: check('body', change.body ?? current.body),
        loadOnStartup: change.loadOnStartup ?? current.loadOnStartup,
      }
      this.database
        .prepare('UPDATE preferences SET title = ?, body = ?, load_on_startup = ?, updated_at = ? WHERE id = ?')
        .run(next.title, next.body, Number(next.loadOnStartup), now(), current.id)
      return this.record(this.get(current.id), 'updated')
    })
  }

  private create(change: PreferenceChange): Preference {
    if (change.remove) throw new Error('remove needs an id')
    const title = check('title', change.title ?? '')
    const body = check('body', change.body ?? '')
    const at = now()
    const id = Number(this.database.prepare('SELECT COALESCE(MAX(preference_id), 0) + 1 AS id FROM preference_versions').get()?.id)
    this.database
      .prepare('INSERT INTO preferences (id, title, body, load_on_startup, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, title, body, Number(change.loadOnStartup ?? false), at, at)
    return this.record(this.get(id), 'added')
  }

  private lastRevision(id: number): number {
    return Number(
      this.database.prepare('SELECT COALESCE(MAX(revision), 0) AS revision FROM preference_versions WHERE preference_id = ?').get(id)
        ?.revision,
    )
  }

  private version({ id, revision }: PreferenceRevision): Row {
    const row = this.database.prepare('SELECT * FROM preference_versions WHERE preference_id = ? AND revision = ?').get(id, revision) as
      Row | undefined
    if (!row) throw new Error(`preference ${id} revision ${revision} not found`)
    return row
  }

  private record(entry: Preference, action: EventAction): Preference {
    const revision = this.lastRevision(entry.id) + 1
    this.database
      .prepare(
        `INSERT INTO preference_versions (preference_id, revision, title, body, load_on_startup, created_at, at, removed)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        revision,
        entry.title,
        entry.body,
        Number(entry.loadOnStartup),
        entry.createdAt,
        entry.updatedAt,
        Number(action === 'deleted'),
      )
    this.database
      .prepare(
        `INSERT INTO preference_events (action, preference_id, name, revision, at, orchestrator_turn_id)
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(action, entry.id, entry.title, revision, now(), runningTurnId(this.database))
    return entry
  }
}

function versionSummary(row: Row) {
  return {
    id: Number(row.preference_id),
    revision: Number(row.revision),
    title: String(row.title),
    loadOnStartup: Number(row.load_on_startup) === 1,
    updatedAt: String(row.at),
    removed: Number(row.removed) === 1,
    bodyLength: String(row.body).length,
  }
}

function check(field: keyof typeof PREFERENCE_LIMITS, value: string): string {
  const text = value.trim()
  if (!text) throw new Error(`${field} is required`)
  if (text.length > PREFERENCE_LIMITS[field]) throw new Error(`${field} must be at most ${PREFERENCE_LIMITS[field]} characters`)
  return text
}

function toPreference(row: Row): Preference {
  return {
    id: Number(row.id),
    title: String(row.title),
    body: String(row.body),
    loadOnStartup: Number(row.load_on_startup) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}
