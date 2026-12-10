import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { temporaryHome } from '../testing/harness.js'
import { Database } from './database.js'
import { MOXY_SCHEMA } from './schema.js'

it('backs up v6 and keeps historical messages expanded', async () => {
  const path = join(await temporaryHome(), 'moxy.db')
  const old = Database.open(path, { version: 6, statements: MOXY_SCHEMA.statements.slice(0, -2), upgrades: {} })
  old.prepare("INSERT INTO orchestrator_turns(engine,status,started_at,output) VALUES ('claude','completed','2026-01-01','Hello')").run()
  old.close()
  const db = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => db.close())
  expect(existsSync(path + '.v6.bak')).toBe(true)
  expect(db.prepare('SELECT output, summary, collapsed FROM orchestrator_turns').get()).toEqual({
    output: 'Hello',
    summary: null,
    collapsed: 0,
  })
})
