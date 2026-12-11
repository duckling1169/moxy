import { existsSync } from 'node:fs'
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { describe, expect, it, onTestFinished } from 'vitest'

import { LEARN_AREAS } from '../contracts/learn.js'
import { temporaryHome } from '../testing/harness.js'
import { Database, DatabaseInUseError } from './database.js'
import type { Schema } from './database.js'
import { openV17 } from './schema-v17.test-helper.js'
import { MOXY_SCHEMA } from './schema.js'

const NOTES: Schema = {
  version: 1,
  statements: ['CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL) STRICT'],
  upgrades: {},
}

const NOTES_V2: Schema = {
  version: 2,
  statements: [
    'CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL) STRICT',
    'CREATE TABLE tags (name TEXT PRIMARY KEY) STRICT',
  ],
  upgrades: { 2: ['CREATE TABLE tags (name TEXT PRIMARY KEY) STRICT'] },
}

async function openNotes() {
  const path = join(await temporaryHome(), 'moxy.db')
  return { path, database: Database.open(path, NOTES) }
}

const bodies = (database: Database) =>
  database
    .prepare('SELECT body FROM notes ORDER BY id')
    .all()
    .map(row => row.body)

describe('Database', () => {
  it('bumps the revision once after a batch of writes and not after reads', async () => {
    const { database } = await openNotes()
    const revisions: number[] = []
    database.onChange(revision => revisions.push(revision))
    database.transaction(() => {
      database.prepare('INSERT INTO notes (body) VALUES (?)').run('one')
      database.prepare('INSERT INTO notes (body) VALUES (?)').run('two')
    })
    await new Promise(resolve => setImmediate(resolve))
    bodies(database)
    await new Promise(resolve => setImmediate(resolve))
    database.prepare('DELETE FROM notes WHERE body = ?').run('one')
    await new Promise(resolve => setImmediate(resolve))

    expect(revisions).toEqual([1, 2])
    expect(database.revision).toBe(2)
    database.close()
  })

  it('commits a transaction and keeps it after reopening', async () => {
    const { path, database } = await openNotes()
    database.transaction(() => database.prepare('INSERT INTO notes (body) VALUES (?)').run('kept'))
    database.close()

    const reopened = Database.open(path, NOTES)
    expect(bodies(reopened)).toEqual(['kept'])
    reopened.close()
  })

  it('rolls back every write in a transaction that throws', async () => {
    const { database } = await openNotes()
    expect(() =>
      database.transaction(() => {
        database.prepare('INSERT INTO notes (body) VALUES (?)').run('lost')
        throw new Error('outcome unknown')
      }),
    ).toThrow('outcome unknown')
    expect(bodies(database)).toEqual([])
    database.close()
  })

  it('refuses asynchronous work inside a transaction and rolls it back', async () => {
    const { database } = await openNotes()
    expect(() =>
      database.transaction(async () => {
        database.prepare('INSERT INTO notes (body) VALUES (?)').run('lost')
      }),
    ).toThrow('synchronously')
    expect(bodies(database)).toEqual([])
    database.close()
  })

  it('refuses a second connection while the first is open', async () => {
    const { path, database } = await openNotes()
    expect(() => Database.open(path, NOTES)).toThrow(DatabaseInUseError)
    database.close()
    Database.open(path, NOTES).close()
  })

  it('upgrades a database forward, backs up the old version, and keeps existing rows', async () => {
    const { path, database } = await openNotes()
    database.prepare('INSERT INTO notes (body) VALUES (?)').run('kept')
    database.close()

    const upgraded = Database.open(path, NOTES_V2)
    onTestFinished(() => upgraded.close())
    expect(bodies(upgraded)).toEqual(['kept'])
    expect(upgraded.prepare('PRAGMA user_version').get()?.user_version).toBe(2)
    upgraded.prepare('INSERT INTO tags (name) VALUES (?)').run('v2')
    expect(upgraded.prepare('SELECT name FROM tags').all()).toEqual([{ name: 'v2' }])

    const backupPath = `${path}.v1.bak`
    expect(existsSync(backupPath)).toBe(true)
    const backup = Database.open(backupPath, NOTES)
    onTestFinished(() => backup.close())
    expect(bodies(backup)).toEqual(['kept'])
  })

  it('refuses an upgrade with a missing step without modifying or backing up the database', async () => {
    const { path, database } = await openNotes()
    database.prepare('INSERT INTO notes (body) VALUES (?)').run('untouched')
    database.close()

    expect(() => Database.open(path, { version: 2, statements: [], upgrades: {} })).toThrow(
      'cannot upgrade database schema from version 1 to 2',
    )
    expect(existsSync(`${path}.v1.bak`)).toBe(false)
    const reopened = Database.open(path, NOTES)
    onTestFinished(() => reopened.close())
    expect(bodies(reopened)).toEqual(['untouched'])
  })

  it('rolls back a failing upgrade and leaves the old version and data intact', async () => {
    const { path, database } = await openNotes()
    database.prepare('INSERT INTO notes (body) VALUES (?)').run('safe')
    database.close()

    expect(() =>
      Database.open(path, {
        version: 2,
        statements: [],
        upgrades: { 2: ['CREATE TABLE tags (name TEXT PRIMARY KEY) STRICT', 'CREATE TABLE broken'] },
      }),
    ).toThrow()
    const reopened = Database.open(path, NOTES)
    onTestFinished(() => reopened.close())
    expect(reopened.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
    expect(bodies(reopened)).toEqual(['safe'])
  })

  it('refuses a database written by a newer Moxy', async () => {
    const { path, database } = await openNotes()
    database.close()
    const v2 = Database.open(path, NOTES_V2)
    v2.close()

    expect(() => Database.open(path, NOTES)).toThrow('newer')
  })

  it('creates the current schema and seeds the orchestrator and learn areas', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    const fresh = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => fresh.close())
    expect(fresh.prepare('PRAGMA user_version').get()?.user_version).toBe(MOXY_SCHEMA.version)
    expect(fresh.prepare('SELECT id, engine FROM orchestrator').all()).toEqual([{ id: 1, engine: 'claude' }])
    expect(fresh.prepare('SELECT id, title FROM learn_topics ORDER BY rowid').all()).toEqual(
      LEARN_AREAS.map(area => ({ id: area.id, title: area.title })),
    )
    expect(fresh.prepare('SELECT COUNT(*) AS rows FROM preferences').get()).toEqual({ rows: 0 })
  })

  it('refuses a pre-v15 Moxy database without creating a backup', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    const older = { ...NOTES, version: 14 }
    Database.open(path, older).close()

    expect(() => Database.open(path, MOXY_SCHEMA)).toThrow(`cannot upgrade database schema from version 14 to ${MOXY_SCHEMA.version}`)
    expect(existsSync(`${path}.v14.bak`)).toBe(false)
    const reopened = Database.open(path, older)
    onTestFinished(() => reopened.close())
    expect(reopened.prepare('PRAGMA user_version').get()?.user_version).toBe(14)
  })

  it('refuses to initialize an unversioned database with an existing schema', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    const unversioned = new DatabaseSync(path)
    unversioned.exec('CREATE TABLE old_notes (body TEXT)')
    unversioned.close()

    expect(() => Database.open(path, MOXY_SCHEMA)).toThrow('cannot initialize a nonempty unversioned database')
    expect(existsSync(`${path}.v0.bak`)).toBe(false)
  })

  it('releases the database when creating the schema fails', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    expect(() => Database.open(path, { version: 1, statements: ['CREATE TABLE broken'], upgrades: {} })).toThrow()
    Database.open(path, NOTES).close()
    await unlink(path)
  })
})

describe('task states upgrade', () => {
  it('keeps the status of superseded tasks and drops the superseded_by value', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    openV17(path).close()
    const raw = new DatabaseSync(path)
    raw.exec('PRAGMA foreign_keys = OFF')
    raw.exec('ALTER TABLE workers DROP COLUMN why')
    raw.exec('DROP TABLE tasks')
    raw.exec(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, repo_root TEXT, plan TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      testing TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed')),
      revision TEXT, how_to_try TEXT, superseded_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT`)
    const insert = raw.prepare(
      `INSERT INTO tasks (id, title, status, superseded_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'then', 'then')`,
    )
    insert.run('open', 'Open', 'in_progress', null)
    insert.run('old', 'Old', 'completed', 'abc123')
    raw.exec('PRAGMA user_version = 15')
    raw.close()

    const upgraded = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => upgraded.close())
    expect(upgraded.prepare('PRAGMA user_version').get()?.user_version).toBe(MOXY_SCHEMA.version)
    expect(upgraded.prepare('SELECT id, status, status_reason, replaced_by, waiting_on FROM tasks ORDER BY id').all()).toEqual([
      { id: 'old', status: 'completed', status_reason: null, replaced_by: null, waiting_on: null },
      { id: 'open', status: 'in_progress', status_reason: null, replaced_by: null, waiting_on: null },
    ])
    expect(existsSync(`${path}.v15.bak`)).toBe(true)

    const fresher = join(await temporaryHome(), 'moxy.db')
    const created = Database.open(fresher, MOXY_SCHEMA)
    onTestFinished(() => created.close())
    const shape = (database: Database) => database.prepare(`SELECT sql FROM sqlite_master WHERE name = 'tasks'`).get()?.sql
    expect(String(shape(upgraded)).replace(/\s+/g, ' ')).toBe(String(shape(created)).replace(/\s+/g, ' '))
  })
})

describe('worker why upgrade', () => {
  it('adds an empty why to existing workers and matches a fresh database', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    openV17(path).close()
    const raw = new DatabaseSync(path)
    raw.exec('ALTER TABLE workers DROP COLUMN why')
    raw.exec(`INSERT INTO workers (id, title, engine, folder, cwd, created_at) VALUES ('old', 'Old', 'claude', '/repo', '/repo', 'then')`)
    raw.exec('PRAGMA user_version = 16')
    raw.close()

    const upgraded = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => upgraded.close())
    expect(upgraded.prepare('PRAGMA user_version').get()?.user_version).toBe(MOXY_SCHEMA.version)
    expect(upgraded.prepare('SELECT id, why FROM workers').all()).toEqual([{ id: 'old', why: '' }])
    expect(existsSync(`${path}.v16.bak`)).toBe(true)

    const created = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
    onTestFinished(() => created.close())
    const columns = (database: Database) =>
      database.prepare(`SELECT name, type, "notnull", dflt_value FROM pragma_table_info('workers')`).all()
    expect(columns(upgraded)).toEqual(columns(created))
  })
})

describe('context audit upgrade', () => {
  it('preserves historical usage with unknown measurements and creates a backup', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    openV17(path).close()
    const v18 = Database.open(path, { ...MOXY_SCHEMA, version: 18 })
    v18
      .prepare(
        `INSERT INTO turn_usage (role, turn, engine, started_at, ended_at, input_tokens)
      VALUES ('orchestrator', 1, 'codex', 'then', 'then', 42)`,
      )
      .run()
    v18.close()

    const upgraded = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => upgraded.close())
    expect(upgraded.prepare('SELECT input_tokens, session_id, session_state, context_first, context_last FROM turn_usage').get()).toEqual({
      input_tokens: 42,
      session_id: null,
      session_state: null,
      context_first: null,
      context_last: null,
    })
    expect(existsSync(`${path}.v18.bak`)).toBe(true)
    const fresh = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
    onTestFinished(() => fresh.close())
    for (const table of ['turn_usage', 'rotation_events']) {
      const columns = (database: Database) =>
        database.prepare(`SELECT name, type, "notnull", dflt_value FROM pragma_table_info('${table}')`).all()
      expect(columns(upgraded)).toEqual(columns(fresh))
    }
  })
})
