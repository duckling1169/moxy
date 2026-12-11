import { existsSync } from 'node:fs'
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { LEARN_AREAS } from '../contracts/learn.js'
import { temporaryHome } from '../testing/harness.js'
import { Database, DatabaseInUseError } from './database.js'
import type { Schema } from './database.js'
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

  it('upgrades a v3 MOXY_SCHEMA database to v4, preserves and maps rows, backs up v3, and matches a fresh v4 schema', async () => {
    const v3Schema: Schema = {
      version: 3,
      statements: [
        `CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, repo_root TEXT, plan TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', testing TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK (status IN ('working', 'done')), revision TEXT, how_to_try TEXT, superseded_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT`,
        `CREATE TABLE workers (id TEXT PRIMARY KEY, task_id TEXT REFERENCES tasks (id), title TEXT NOT NULL, engine TEXT NOT NULL, model TEXT, effort TEXT, folder TEXT NOT NULL, cwd TEXT NOT NULL, repo_root TEXT, branch TEXT, base TEXT, base_commit TEXT, native_session_id TEXT, created_at TEXT NOT NULL) STRICT`,
        `CREATE TABLE worker_turns (worker_id TEXT NOT NULL REFERENCES workers (id), number INTEGER NOT NULL, model TEXT, effort TEXT, input TEXT NOT NULL, output TEXT, status TEXT NOT NULL CHECK (status IN ('running', 'finished', 'failed', 'stopped', 'interrupted')), error TEXT, started_at TEXT NOT NULL, ended_at TEXT, PRIMARY KEY (worker_id, number)) STRICT`,
        `CREATE TABLE integrations (id INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks (id), worker_id TEXT NOT NULL REFERENCES workers (id), repo_root TEXT NOT NULL, branch TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('running', 'merged', 'refused', 'interrupted')), revision TEXT, error TEXT, started_at TEXT NOT NULL, ended_at TEXT) STRICT`,
        `CREATE INDEX worker_turns_running ON worker_turns (status) WHERE status = 'running'`,
        `CREATE TABLE leader (id INTEGER PRIMARY KEY CHECK (id = 1), engine TEXT NOT NULL, model TEXT, effort TEXT, native_session_id TEXT, session_epoch INTEGER NOT NULL DEFAULT 0, session_chars INTEGER NOT NULL DEFAULT 0, session_turns INTEGER NOT NULL DEFAULT 0, context_used INTEGER, context_limit INTEGER) STRICT`,
        `INSERT INTO leader (id, engine) VALUES (1, 'claude')`,
        `CREATE TABLE leader_turns (id INTEGER PRIMARY KEY, engine TEXT NOT NULL, model TEXT, effort TEXT, status TEXT NOT NULL CHECK (status IN ('running', 'finished', 'failed', 'stopped', 'interrupted')), output TEXT, error TEXT, started_at TEXT NOT NULL, ended_at TEXT, retried_at TEXT, session_epoch INTEGER NOT NULL DEFAULT 0, recovery TEXT) STRICT`,
        `CREATE TABLE inbox (id INTEGER PRIMARY KEY, source TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('user_message', 'worker_turn_ended', 'follow_up')), body TEXT NOT NULL, received_at TEXT NOT NULL, leader_turn_id INTEGER REFERENCES leader_turns (id), interrupted_deliveries INTEGER NOT NULL DEFAULT 0) STRICT`,
        `CREATE INDEX inbox_pending ON inbox (id) WHERE leader_turn_id IS NULL`,
        `CREATE TABLE follow_ups (id TEXT PRIMARY KEY, source TEXT NOT NULL UNIQUE, prompt TEXT NOT NULL, due_at TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'cancelled')), created_at TEXT NOT NULL, ended_at TEXT) STRICT`,
        `CREATE INDEX follow_ups_due ON follow_ups (due_at) WHERE status = 'pending'`,
        `CREATE TABLE memory (id INTEGER PRIMARY KEY CHECK (id = 1), instructions TEXT NOT NULL DEFAULT '', preferences TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL) STRICT`,
        `INSERT INTO memory (id, updated_at) VALUES (1, '2026-11-19T12:00:00.000Z')`,
        `CREATE TABLE project_notes (repo_root TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT`,
      ],
      upgrades: {},
    }
    const v3Path = join(await temporaryHome(), 'v3.db')
    const v3 = Database.open(v3Path, v3Schema)
    const at = '2026-11-19T12:00:00.000Z'
    v3.prepare(
      `INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES ('t1', 'Open', 'working', ?, ?), ('t2', 'Closed', 'done', ?, ?)`,
    ).run(at, at, at, at)
    v3.prepare(
      `INSERT INTO workers (id, task_id, title, engine, folder, cwd, created_at) VALUES ('w1', 't1', 'Worker', 'codex', '/r', '/r', ?)`,
    ).run(at)
    v3.prepare(
      `INSERT INTO worker_turns (worker_id, number, input, status, started_at) VALUES
        ('w1', 1, 'a', 'running', ?), ('w1', 2, 'b', 'finished', ?), ('w1', 3, 'c', 'failed', ?),
        ('w1', 4, 'd', 'stopped', ?), ('w1', 5, 'e', 'interrupted', ?)`,
    ).run(at, at, at, at, at)
    v3.prepare(
      `INSERT INTO integrations (id, task_id, worker_id, repo_root, branch, status, started_at) VALUES
        (1, 't1', 'w1', '/r', 'moxy/a', 'running', ?), (2, 't1', 'w1', '/r', 'moxy/b', 'merged', ?),
        (3, 't1', 'w1', '/r', 'moxy/c', 'refused', ?), (4, 't1', 'w1', '/r', 'moxy/d', 'interrupted', ?)`,
    ).run(at, at, at, at)
    v3.prepare(`UPDATE leader SET engine = 'codex', model = 'gpt-5', session_turns = 3 WHERE id = 1`).run()
    const legacyRecovery = JSON.stringify({ provider: 'claude', resetsAt: null, suggested: null, reason: 'rate limited' })
    v3.prepare(
      `INSERT INTO leader_turns (id, engine, status, started_at, recovery) VALUES
        (1, 'claude', 'finished', ?, NULL), (2, 'claude', 'failed', ?, ?), (3, 'codex', 'stopped', ?, NULL), (4, 'codex', 'interrupted', ?, NULL)`,
    ).run(at, at, legacyRecovery, at, at)
    v3.prepare(
      `INSERT INTO inbox (id, source, kind, body, received_at, leader_turn_id) VALUES (1, 'user:1', 'user_message', '{"text":"hi"}', ?, 1)`,
    ).run(at)
    v3.prepare(
      `INSERT INTO follow_ups (id, source, prompt, due_at, status, created_at) VALUES
        ('f1', 'follow-up:f1', 'Later', ?, 'pending', ?), ('f2', 'follow-up:f2', 'Done', ?, 'done', ?), ('f3', 'follow-up:f3', 'No', ?, 'cancelled', ?)`,
    ).run(at, at, at, at, at, at)
    v3.prepare('UPDATE memory SET preferences = ? WHERE id = 1').run('Keep tests focused')
    v3.prepare('INSERT INTO project_notes (repo_root, body, updated_at) VALUES (?, ?, ?)').run('/r', 'Repo note', at)
    v3.close()

    const upgraded = Database.open(v3Path, MOXY_SCHEMA)
    onTestFinished(() => upgraded.close())
    expect(existsSync(`${v3Path}.v3.bak`)).toBe(true)
    expect(upgraded.prepare('PRAGMA user_version').get()?.user_version).toBe(MOXY_SCHEMA.version)
    expect(upgraded.prepare('SELECT id, status FROM tasks ORDER BY id').all()).toEqual([
      { id: 't1', status: 'in_progress' },
      { id: 't2', status: 'completed' },
    ])
    expect(upgraded.prepare('SELECT number, status, sender FROM worker_turns ORDER BY number').all()).toEqual([
      { number: 1, status: 'in_progress', sender: 'moxy' },
      { number: 2, status: 'completed', sender: 'moxy' },
      { number: 3, status: 'failed', sender: 'moxy' },
      { number: 4, status: 'cancelled', sender: 'moxy' },
      { number: 5, status: 'cancelled', sender: 'moxy' },
    ])
    expect(upgraded.prepare('SELECT id, status FROM merges ORDER BY id').all()).toEqual([
      { id: 1, status: 'in_progress' },
      { id: 2, status: 'completed' },
      { id: 3, status: 'failed' },
      { id: 4, status: 'cancelled' },
    ])
    expect(upgraded.prepare('SELECT engine, model, session_turns FROM orchestrator WHERE id = 1').get()).toEqual({
      engine: 'codex',
      model: 'gpt-5',
      session_turns: 3,
    })
    expect(upgraded.prepare('SELECT id, status, recovery FROM orchestrator_turns ORDER BY id').all()).toEqual([
      { id: 1, status: 'completed', recovery: null },
      {
        id: 2,
        status: 'failed',
        recovery: JSON.stringify({ resetsAt: null, suggested: null, reason: 'rate limited', engine: 'claude' }),
      },
      { id: 3, status: 'cancelled', recovery: null },
      { id: 4, status: 'cancelled', recovery: null },
    ])
    expect(upgraded.prepare('SELECT id, orchestrator_turn_id FROM inbox').all()).toEqual([{ id: 1, orchestrator_turn_id: 1 }])
    expect(upgraded.prepare('SELECT id, status FROM follow_ups ORDER BY id').all()).toEqual([
      { id: 'f1', status: 'pending' },
      { id: 'f2', status: 'completed' },
      { id: 'f3', status: 'cancelled' },
    ])
    expect(upgraded.prepare('SELECT title, body, load_on_startup FROM preferences').all()).toEqual([
      { title: 'Keep tests focused', body: 'Keep tests focused', load_on_startup: 0 },
    ])
    expect(upgraded.prepare('SELECT body FROM project_notes WHERE repo_root = ?').get('/r')?.body).toBe('Repo note')

    const freshPath = join(await temporaryHome(), 'fresh.db')
    const fresh = Database.open(freshPath, MOXY_SCHEMA)
    onTestFinished(() => fresh.close())
    const masterSql = 'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name'
    expect(upgraded.prepare(masterSql).all()).toEqual(fresh.prepare(masterSql).all())
  })

  it('upgrades a v5 MOXY_SCHEMA database to v6, preserves existing data, seeds the 10 learn areas, and matches a fresh v6 schema', async () => {
    const v5Schema: Schema = {
      version: 5,
      statements: MOXY_SCHEMA.statements.slice(0, 15),
      upgrades: {},
    }
    const v5Path = join(await temporaryHome(), 'v5.db')
    const v5 = Database.open(v5Path, v5Schema)
    const at = '2026-11-21T12:00:00.000Z'
    v5.prepare(`INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES ('t1', 'Keep task', 'in_progress', ?, ?)`).run(at, at)
    v5.prepare(
      `INSERT INTO workers (id, task_id, title, engine, folder, cwd, created_at) VALUES ('w1', 't1', 'Worker', 'claude', '/r', '/r', ?)`,
    ).run(at)
    v5.prepare(
      `INSERT INTO worker_turns (worker_id, number, input, sender, status, started_at) VALUES ('w1', 1, 'hello', 'user', 'completed', ?)`,
    ).run(at)
    v5.prepare(`UPDATE memory SET instructions = 'Stay concise' WHERE id = 1`).run()
    v5.close()

    const upgraded = Database.open(v5Path, MOXY_SCHEMA)
    onTestFinished(() => upgraded.close())
    expect(existsSync(`${v5Path}.v5.bak`)).toBe(true)
    expect(upgraded.prepare('PRAGMA user_version').get()?.user_version).toBe(MOXY_SCHEMA.version)
    expect(upgraded.prepare('SELECT id, title, status FROM tasks').all()).toEqual([{ id: 't1', title: 'Keep task', status: 'in_progress' }])
    expect(upgraded.prepare('SELECT worker_id, number, sender, status FROM worker_turns').all()).toEqual([
      { worker_id: 'w1', number: 1, sender: 'user', status: 'completed' },
    ])
    expect(upgraded.prepare('SELECT title, body, load_on_startup FROM preferences').all()).toEqual([
      { title: 'Stay concise', body: 'Stay concise', load_on_startup: 1 },
    ])
    expect(upgraded.prepare('SELECT id, title FROM learn_topics ORDER BY rowid').all()).toEqual(
      LEARN_AREAS.map(area => ({ id: area.id, title: area.title })),
    )

    const freshPath = join(await temporaryHome(), 'fresh-v6.db')
    const fresh = Database.open(freshPath, MOXY_SCHEMA)
    onTestFinished(() => fresh.close())
    const masterSql = 'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name'
    expect(upgraded.prepare(masterSql).all()).toEqual(fresh.prepare(masterSql).all())
    expect(fresh.prepare('SELECT id, title FROM learn_topics ORDER BY rowid').all()).toEqual(
      LEARN_AREAS.map(area => ({ id: area.id, title: area.title })),
    )
  })

  it('releases the database when creating the schema fails', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    expect(() => Database.open(path, { version: 1, statements: ['CREATE TABLE broken'], upgrades: {} })).toThrow()
    Database.open(path, NOTES).close()
    await unlink(path)
  })
})
