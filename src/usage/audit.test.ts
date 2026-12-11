import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { UsageAudit } from './audit.js'

it('pages and filters metadata without exposing content', async () => {
  const db = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => db.close())
  const insert = db.prepare('INSERT INTO rotation_events (occurred_at, role, engine, session_id, reason) VALUES (?, ?, ?, ?, ?)')
  insert.run('2026-12-01T00:00:00.000Z', 'worker', 'codex', 'one', 'threshold')
  insert.run('2026-12-02T00:00:00.000Z', 'worker', 'codex', 'one', 'threshold')
  insert.run('2026-12-03T00:00:00.000Z', 'orchestrator', 'claude', 'two', 'threshold')
  const audit = new UsageAudit(db)
  const filter = {
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-04T00:00:00.000Z',
    engine: 'codex',
    role: 'worker',
    session: 'one',
    after: 0,
    limit: 1,
  }
  const first = audit.list('rotation', filter)
  expect(first.rows).toHaveLength(1)
  expect(first.next).toBe(1)
  const second = audit.list('rotation', { ...filter, after: first.next ?? 0 })
  expect(second.rows).toHaveLength(1)
  expect(second.next).toBeNull()
  expect(audit.list('rotation', { ...filter, session: 'two' }).rows).toEqual([])
})
