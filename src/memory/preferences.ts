import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'

export type Preference = { id: number; title: string; body: string; loadOnStartup: boolean; createdAt: string; updatedAt: string }
export type PreferenceSummary = Pick<Preference, 'id' | 'title' | 'loadOnStartup'>
export type PreferenceChange = {
  id?: number
  title?: string
  body?: string
  loadOnStartup?: boolean
  remove?: boolean
}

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

  update(change: PreferenceChange): Preference | { id: number; removed: true } {
    return this.database.transaction(() => {
      if (change.id === undefined) return this.create(change)
      const current = this.get(change.id)
      if (change.remove) {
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
      return this.get(current.id)
    })
  }

  private create(change: PreferenceChange): Preference {
    if (change.remove) throw new Error('remove needs an id')
    const title = check('title', change.title ?? '')
    const body = check('body', change.body ?? '')
    const at = now()
    const result = this.database
      .prepare('INSERT INTO preferences (title, body, load_on_startup, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(title, body, Number(change.loadOnStartup ?? false), at, at)
    return this.get(Number(result.lastInsertRowid))
  }

  private get(id: number): Preference {
    const row = this.database.prepare('SELECT * FROM preferences WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new Error(`preference ${id} not found`)
    return toPreference(row)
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
