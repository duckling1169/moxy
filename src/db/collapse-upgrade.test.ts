import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { temporaryHome } from '../testing/harness.js'
import { Database } from './database.js'
import { MOXY_SCHEMA } from './schema.js'

it.each([
  [6, 4],
  [7, 2],
  [8, 1],
])('upgrades v%i and preserves historical replies', async (version, omitted) => {
  const path = join(await temporaryHome(), 'moxy.db')
  const old = Database.open(path, { version, statements: MOXY_SCHEMA.statements.slice(0, -omitted), upgrades: {} })
  old.prepare("INSERT INTO orchestrator_turns(engine,status,started_at,output) VALUES ('claude','completed','2026-01-01','Hello')").run()
  old.close()
  const db = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => db.close())
  expect(existsSync(path + '.v' + String(version) + '.bak')).toBe(true)
  expect(db.prepare('SELECT output, summary, collapsed, attachments_json, progress_json FROM orchestrator_turns').get()).toEqual({
    output: 'Hello',
    summary: null,
    collapsed: 0,
    attachments_json: '[]',
    progress_json: '[]',
  })
})
