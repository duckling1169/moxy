import { join } from 'node:path'

import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { ConversationStore } from '../orchestrator/store.js'
import { temporaryHome } from '../testing/harness.js'
import { Preferences } from './preferences.js'

async function open() {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { database, preferences: new Preferences(database), store: new ConversationStore(database) }
}

function events(database: Database) {
  return database.prepare('SELECT * FROM preference_events ORDER BY id').all()
}

it('records an event for each preference action with its version and no content', async () => {
  const { database, preferences } = await open()
  const created = preferences.update({ title: 'Process', body: 'Secret rule one' }) as { id: number }
  preferences.update({ id: created.id, body: 'Secret rule two' })
  preferences.update({ id: created.id, remove: true })
  preferences.restore({ id: created.id, revision: 2 })
  expect(events(database).map(({ action, preference_id, name, revision }) => ({ action, preference_id, name, revision }))).toEqual(
    ['added', 'updated', 'deleted', 'restored'].map((action, index) => ({
      action,
      preference_id: created.id,
      name: 'Process',
      revision: index + 1,
    })),
  )
  expect(JSON.stringify(events(database))).not.toContain('Secret')
})

it('records the running orchestrator turn', async () => {
  const { database, preferences } = await open()
  preferences.update({ title: 'Before', body: 'No turn' })
  database
    .prepare(`INSERT INTO orchestrator_turns (engine, status, started_at) VALUES ('claude', 'in_progress', '2026-01-01T00:00:00.000Z')`)
    .run()
  preferences.update({ title: 'During', body: 'In turn' })
  expect(events(database).map(({ orchestrator_turn_id }) => orchestrator_turn_id)).toEqual([null, 1])
})

it('puts a preference row in the conversation with the text of its version', async () => {
  const { preferences, store } = await open()
  const { id } = preferences.update({ title: 'Process', body: 'First rule' }) as { id: number }
  preferences.update({ id, body: 'Second rule' })
  const rows = store.conversationPage().entries.flatMap(entry => (entry.role === 'event' ? [entry] : []))
  expect(rows.map(({ action, name, revision, text }) => ({ action, name, revision, text }))).toEqual([
    { action: 'added', name: 'Process', revision: 1, text: 'First rule' },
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
