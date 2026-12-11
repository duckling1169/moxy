import { join } from 'node:path'

import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { UsageAudit } from './audit.js'
import { UsageRecorder } from './recorder.js'
import type { UsedTurn } from './recorder.js'
import { UsageStore } from './store.js'

async function open() {
  const home = await temporaryHome()
  const database = Database.open(join(home, 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { database, home, store: new UsageStore(database), recorder: new UsageRecorder(new UsageStore(database), home) }
}

const worker = (turn: number, extra: Partial<UsedTurn>): UsedTurn => ({
  role: 'worker',
  workerId: 'w1',
  turn,
  engine: 'codex',
  model: null,
  effort: null,
  cwd: '.',
  startedAt: '2026-12-10T10:00:00.000Z',
  endedAt: '2026-12-10T10:00:01.000Z',
  ...extra,
})

it('records a failed resume as a resume_fallback boundary linking old and new sessions', async () => {
  const { database, recorder } = await open()
  await recorder.record(worker(1, { sessionState: 'fresh' }), { nativeSessionId: 'secret-native-1' })
  await recorder.record(worker(2, { sessionState: 'resumed' }), { nativeSessionId: 'secret-native-1' })
  await recorder.record(worker(3, { sessionState: 'fresh', resumeAttempted: true }), { nativeSessionId: 'secret-native-2' })
  const events = database.prepare('SELECT role, engine, reason, session_id, next_session_id FROM rotation_events').all()
  expect(events).toEqual([
    { role: 'worker', engine: 'codex', reason: 'resume_fallback', session_id: 'worker:w1:1', next_session_id: 'worker:w1:3' },
  ])
  expect(JSON.stringify(database.prepare('SELECT * FROM rotation_events').all())).not.toContain('secret-native')
  expect(database.prepare('SELECT session_id FROM turn_usage WHERE turn = 3').get()).toEqual({ session_id: 'worker:w1:3' })
})

it('records an unobserved cause as unknown and nothing for a worker first session', async () => {
  const { database, recorder } = await open()
  await recorder.record(worker(1, { sessionState: 'fresh' }), { nativeSessionId: 'n1' })
  expect(database.prepare('SELECT COUNT(*) AS n FROM rotation_events').get()).toEqual({ n: 0 })
  await recorder.record(worker(2, { sessionState: 'fresh', resumeAttempted: false }), { nativeSessionId: 'n2' })
  expect(database.prepare('SELECT reason, session_id, next_session_id FROM rotation_events').all()).toEqual([
    { reason: 'unknown', session_id: 'worker:w1:1', next_session_id: 'worker:w1:2' },
  ])
})

it('pages and filters context measurements by range, engine, role and session', async () => {
  const { database, store } = await open()
  const base = {
    model: null,
    effort: null,
    calls: null,
    input: null,
    cacheRead: null,
    cacheWrite: null,
    output: null,
    contextUsed: null,
    contextSize: null,
    endedAt: '2026-12-10T10:00:00.000Z',
  }
  const add = (workerId: string | null, turn: number, at: [string, 'codex' | 'claude', string]) => {
    const [startedAt, engine, sessionId] = at
    store.record({
      ...base,
      role: workerId ? 'worker' : 'orchestrator',
      workerId,
      turn,
      engine,
      startedAt,
      sessionId,
      sessionState: 'fresh',
      contextLast: turn,
    })
  }
  add('w1', 1, ['2026-12-01T00:00:00.000Z', 'codex', 'a'])
  add('w1', 2, ['2026-12-02T00:00:00.000Z', 'codex', 'a'])
  add('w1', 3, ['2026-12-03T00:00:00.000Z', 'codex', 'b'])
  add(null, 4, ['2026-12-03T00:00:00.000Z', 'claude', 'orchestrator:0'])
  add('w1', 5, ['2026-12-09T00:00:00.000Z', 'codex', 'a'])
  const audit = new UsageAudit(database)
  const window = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-05T00:00:00.000Z', after: 0, limit: 2 }
  const first = audit.list('context', { ...window, engine: 'codex', role: 'worker' })
  expect(first.rows.map(row => row.turn)).toEqual([1, 2])
  expect(first.next).toBe(2)
  const second = audit.list('context', { ...window, engine: 'codex', role: 'worker', after: first.next ?? 0 })
  expect(second.rows.map(row => row.turn)).toEqual([3])
  expect(second.next).toBeNull()
  expect(audit.list('context', { ...window, limit: 10, session: 'a' }).rows.map(row => row.turn)).toEqual([1, 2])
  expect(audit.list('context', { ...window, limit: 10, role: 'orchestrator' }).rows.map(row => row.turn)).toEqual([4])
  expect(audit.list('context', { ...window, limit: 10 }).rows.map(row => row.turn)).toEqual([1, 2, 3, 4])
})
