import { join } from 'node:path'

import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { CREATE_NOTE_EVENTS, CREATE_PREFERENCE_EVENTS } from '../db/schema-recall.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { ConversationStore } from '../orchestrator/store.js'
import { temporaryHome } from '../testing/harness.js'
import { Notes } from './notes.js'

async function open() {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { database, notes: new Notes(database), store: new ConversationStore(database) }
}

function events(database: Database) {
  return database.prepare('SELECT * FROM note_events ORDER BY id').all()
}

it('records an event for each note action with its revision and no content', async () => {
  const { database, notes } = await open()
  const { id } = notes.create({ title: 'Plan', body: 'Secret note one' })
  notes.update({ id, body: 'Secret note two' })
  notes.delete(id)
  notes.restore({ id, revision: 2 })
  expect(events(database).map(({ action, note_id, name, revision }) => ({ action, note_id, name, revision }))).toEqual(
    ['added', 'updated', 'deleted', 'restored'].map((action, index) => ({
      action,
      note_id: id,
      name: 'Plan',
      revision: index + 1,
    })),
  )
  expect(JSON.stringify(events(database))).not.toContain('Secret')
})

it('records the running orchestrator turn and the task that triggered a write', async () => {
  const { database, notes } = await open()
  notes.create({ title: 'Before', body: 'No turn' })
  database
    .prepare(`INSERT INTO orchestrator_turns (engine, status, started_at) VALUES ('claude', 'in_progress', '2026-01-01T00:00:00.000Z')`)
    .run()
  database.prepare(`INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES ('t1', 'Task', 'in_progress', 'a', 'b')`).run()
  notes.createInTransaction({ title: 'Feedback', body: 'Note', taskIds: ['t1'] }, 't1')
  expect(events(database).map(({ orchestrator_turn_id, task_id }) => [orchestrator_turn_id, task_id])).toEqual([
    [null, null],
    [1, 't1'],
  ])
})

it('adds no conversation row for notes', async () => {
  const { notes, store } = await open()
  notes.create({ title: 'Plan', body: 'A note' })
  expect(store.conversationPage().entries).toEqual([])
})

it('creates both event tables when upgrading from version 19', async () => {
  const path = join(await temporaryHome(), 'moxy.db')
  const statements = MOXY_SCHEMA.statements.filter(statement => statement !== CREATE_NOTE_EVENTS && statement !== CREATE_PREFERENCE_EVENTS)
  Database.open(path, { ...MOXY_SCHEMA, version: 19, statements }).close()
  const upgraded = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => upgraded.close())
  expect(upgraded.prepare('SELECT count(*) AS total FROM note_events').get()?.total).toBe(0)
  expect(upgraded.prepare('SELECT count(*) AS total FROM preference_events').get()?.total).toBe(0)
})
