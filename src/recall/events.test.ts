import { join } from 'node:path'

import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { CREATE_MEMORY_EVENTS } from '../db/schema-recall.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { ConversationStore } from '../orchestrator/store.js'
import { temporaryHome } from '../testing/harness.js'
import { Notes } from './notes.js'
import { Preferences } from './preferences.js'

async function open() {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { database, preferences: new Preferences(database), notes: new Notes(database), store: new ConversationStore(database) }
}

function events(database: Database) {
  return database.prepare('SELECT * FROM memory_events ORDER BY id').all()
}

it('records an event for each preference write with its version and no content', async () => {
  const { database, preferences } = await open()
  const created = preferences.update({ title: 'Process', body: 'Secret rule one' }) as { id: number }
  preferences.update({ id: created.id, body: 'Secret rule two' })
  preferences.update({ id: created.id, remove: true })
  preferences.restore({ id: created.id, revision: 2 })
  expect(events(database).map(({ kind, action, item_id, name, revision }) => ({ kind, action, item_id, name, revision }))).toEqual(
    ['created', 'updated', 'deleted', 'restored'].map((action, index) => ({
      kind: 'preference',
      action,
      item_id: created.id,
      name: 'Process',
      revision: index + 1,
    })),
  )
  expect(JSON.stringify(events(database))).not.toContain('Secret')
})

it('records an event for each note write with its revision and no content', async () => {
  const { database, notes } = await open()
  const { id } = notes.create({ title: 'Plan', body: 'Secret note one' })
  notes.update({ id, body: 'Secret note two' })
  notes.delete(id)
  notes.restore({ id, revision: 2 })
  expect(events(database).map(({ kind, action, item_id, name, revision }) => ({ kind, action, item_id, name, revision }))).toEqual(
    ['created', 'updated', 'deleted', 'restored'].map((action, index) => ({
      kind: 'note',
      action,
      item_id: id,
      name: 'Plan',
      revision: index + 1,
    })),
  )
  expect(JSON.stringify(events(database))).not.toContain('Secret')
})

it('records the running orchestrator turn and the task that triggered a write', async () => {
  const { database, preferences, notes } = await open()
  preferences.update({ title: 'Before', body: 'No turn' })
  database
    .prepare(`INSERT INTO orchestrator_turns (engine, status, started_at) VALUES ('claude', 'in_progress', '2026-01-01T00:00:00.000Z')`)
    .run()
  preferences.update({ title: 'During', body: 'In turn' })
  database.prepare(`INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES ('t1', 'Task', 'in_progress', 'a', 'b')`).run()
  notes.createInTransaction({ title: 'Feedback', body: 'Note', taskIds: ['t1'] }, 't1')
  expect(events(database).map(({ orchestrator_turn_id, task_id }) => [orchestrator_turn_id, task_id])).toEqual([
    [null, null],
    [1, null],
    [1, 't1'],
  ])
})

it('puts a preference row in the conversation with the text of its version, and no row for notes', async () => {
  const { preferences, notes, store } = await open()
  const { id } = preferences.update({ title: 'Process', body: 'First rule' }) as { id: number }
  preferences.update({ id, body: 'Second rule' })
  notes.create({ title: 'Plan', body: 'A note' })
  const rows = store.conversationPage().entries.flatMap(entry => (entry.role === 'event' ? [entry] : []))
  expect(rows.map(({ action, name, revision, text }) => ({ action, name, revision, text }))).toEqual([
    { action: 'created', name: 'Process', revision: 1, text: 'First rule' },
    { action: 'updated', name: 'Process', revision: 2, text: 'Second rule' },
  ])
  expect(store.conversationPage().entries).toHaveLength(2)
  expect(store.conversation().filter(entry => entry.role === 'event')).toEqual(rows)
})

it('pages preference rows in time order with messages', async () => {
  const { database, preferences, store } = await open()
  database
    .prepare(
      `INSERT INTO inbox (source, kind, body, received_at) VALUES ('s', 'user_message', '{"text":"hi"}', '2000-01-01T00:00:00.000Z')`,
    )
    .run()
  preferences.update({ title: 'Process', body: 'Rule' })
  const first = store.conversationPage({ limit: 1 })
  expect(first.entries.map(entry => entry.role)).toEqual(['event'])
  expect(store.conversationPage({ limit: 1, before: first.cursor ?? '' }).entries.map(entry => entry.role)).toEqual(['user'])
})

it('creates the events table when upgrading from the previous version', async () => {
  const path = join(await temporaryHome(), 'moxy.db')
  const statements = MOXY_SCHEMA.statements.filter(statement => statement !== CREATE_MEMORY_EVENTS)
  Database.open(path, { ...MOXY_SCHEMA, version: 19, statements }).close()
  const upgraded = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => upgraded.close())
  expect(upgraded.prepare('SELECT count(*) AS total FROM memory_events').get()?.total).toBe(0)
})
