import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ConversationStore } from '../orchestrator/store.js'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { openRestartRecord, restartRecordStore } from './restart-record.js'
import { Restarter } from './restart.js'

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'moxy-restart-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

const exists = (path: string) =>
  readFile(path, 'utf8').then(
    () => true,
    () => false,
  )

function restarter(path: string, launch: () => Promise<void>) {
  return new Restarter({
    waiting: () => ({ reply: false, workers: 0 }),
    available: async () => true,
    launch,
    stop: async () => undefined,
    record: restartRecordStore(path),
    log: vi.fn(),
  })
}

it('saves the record when a restart is requested', async () => {
  const path = join(dir, 'restart-request.json')
  await restarter(path, async () => undefined).request('check the build')
  const saved = JSON.parse(await readFile(path, 'utf8')) as { requestedAt: string; note: string }
  expect(saved.note).toBe('check the build')
  expect(saved.requestedAt).toMatch(/^\d{4}-/)
})

it('leaves no record when the helper cannot start', async () => {
  const path = join(dir, 'restart-request.json')
  await expect(restarter(path, () => Promise.reject(new Error('spawn failed'))).request('x')).rejects.toThrow('spawn failed')
  expect(await exists(path)).toBe(false)
})

it('posts one inbox message with the note at startup and clears the record', async () => {
  const path = join(dir, 'restart-request.json')
  await restartRecordStore(path).save('carry on')
  const database = Database.open(join(dir, 'test.db'), MOXY_SCHEMA)
  const conversation = new ConversationStore(database)
  await openRestartRecord(path, conversation)
  expect(await exists(path)).toBe(false)
  await openRestartRecord(path, conversation)
  const begun = conversation.beginTurn()
  expect(begun?.items).toHaveLength(1)
  expect(JSON.stringify(begun?.items[0]?.body)).toContain('Moxy restarted at your request (requested ')
  expect(JSON.stringify(begun?.items[0]?.body)).toContain('Note: carry on')
  database.close()
})
