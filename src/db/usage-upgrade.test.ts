import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

import { temporaryHome } from '../testing/harness.js'
import { Database } from './database.js'
import { MOXY_SCHEMA } from './schema.js'

const schemaOf = (database: Database) =>
  database.prepare(`SELECT name, sql FROM sqlite_master WHERE name LIKE 'turn_usage%' ORDER BY name`).all()

it('upgrades v10 to v11, keeps turns, backs up v10 and matches a fresh v11 schema', async () => {
  const home = await temporaryHome()
  const path = join(home, 'moxy.db')
  const old = Database.open(path, { version: 10, statements: MOXY_SCHEMA.statements.slice(0, -7), upgrades: {} })
  old.prepare("INSERT INTO orchestrator_turns(engine,status,started_at,output) VALUES ('claude','completed','2026-01-01','Hello')").run()
  old.close()

  const upgraded = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => upgraded.close())
  expect(existsSync(`${path}.v10.bak`)).toBe(true)
  expect(upgraded.prepare('PRAGMA user_version').get()?.user_version).toBe(MOXY_SCHEMA.version)
  expect(upgraded.prepare('SELECT output FROM orchestrator_turns').get()).toEqual({ output: 'Hello' })
  expect(upgraded.prepare('SELECT COUNT(*) AS rows FROM turn_usage').get()).toEqual({ rows: 0 })

  const fresh = Database.open(join(home, 'fresh.db'), MOXY_SCHEMA)
  onTestFinished(() => fresh.close())
  expect(schemaOf(upgraded)).toEqual(schemaOf(fresh))
})
