import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { usageLine } from './format.js'
import { UsageRecorder } from './recorder.js'
import type { UsedTurn } from './recorder.js'
import { UsageStore } from './store.js'

async function open() {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { database, store: new UsageStore(database) }
}

const NONE = { calls: null, input: null, cacheRead: null, cacheWrite: null, output: null, contextUsed: null, contextSize: null }
const turn: UsedTurn = {
  role: 'worker',
  workerId: 'w1',
  turn: 1,
  engine: 'agy',
  model: null,
  effort: null,
  cwd: '/work',
  startedAt: '2026-12-01T10:00:00.000Z',
  endedAt: '2026-12-01T10:01:00.000Z',
}

it('formats a compact usage line and skips unreported figures', () => {
  expect(
    usageLine({ calls: 14, input: 36_000, cacheRead: 1_164_000, cacheWrite: 0, output: 8000, contextUsed: 95_000, contextSize: 1_000_000 }),
  ).toBe('usage: 14 calls · 1.2M in (97% cached) · 8k out · ctx 95k/1M')
  expect(usageLine({ ...NONE, contextUsed: 900 })).toBe('usage: ctx 900')
  expect(usageLine(NONE)).toBeNull()
})

it('keeps orchestrator and worker turns in one table and totals them by engine and role', async () => {
  const { store } = await open()
  const tokens = { calls: 2, input: 10, cacheRead: 90, cacheWrite: 0, output: 5, contextUsed: 100, contextSize: 1000 }
  store.record({ ...turn, ...tokens })
  store.record({ ...turn, turn: 2, startedAt: '2026-12-02T10:00:00.000Z', ...tokens })
  store.record({ ...turn, role: 'orchestrator', workerId: null, turn: 7, engine: 'claude', ...NONE })
  store.record({ ...turn, turn: 3, startedAt: '2026-12-09T10:00:00.000Z', ...tokens })
  store.record({ ...turn, ...tokens, input: 20 })

  expect(store.totals({ from: '2026-12-01', to: '2026-12-03' })).toEqual([
    { engine: 'agy', role: 'worker', turns: 2, calls: 4, input: 30, cacheRead: 180, cacheWrite: 0, output: 10 },
    { engine: 'claude', role: 'orchestrator', turns: 1, calls: null, input: null, cacheRead: null, cacheWrite: null, output: null },
  ])
  expect([...store.forWorker('w1').keys()]).toEqual([1, 2, 3])
  expect(store.forWorker('w1').get(1)).toEqual({ ...tokens, input: 20 })
})

it('records reported usage and returns a warning instead of failing when the log is missing', async () => {
  const { store } = await open()
  const home = await temporaryHome()
  const recorder = new UsageRecorder(store, home)
  const reported = { calls: null, input: 4, cacheRead: null, cacheWrite: null, output: 2 }
  expect(
    (await recorder.record({ ...turn, engine: 'codex' }, { nativeSessionId: 'gone', usage: reported, context: { used: 8, limit: 80 } }))
      .warnings,
  ).toEqual(['token usage unavailable: no Codex session log was found for this session'])
  expect(store.forWorker('w1').get(1)).toEqual({ ...reported, contextUsed: 8, contextSize: 80 })
})

it('never stores zero for figures nobody reported', async () => {
  const { store } = await open()
  expect((await new UsageRecorder(store).record(turn, { nativeSessionId: null })).warnings).toEqual([])
  expect(store.forWorker('w1').get(1)).toEqual(NONE)
})

it('measures Codex first and final context from the rollout and drops readings beyond the window', async () => {
  const home = await temporaryHome()
  const day = join(home, '.codex', 'sessions', '2026', '12', '01')
  await mkdir(day, { recursive: true })
  const event = (at: string, input: number, size: number) =>
    JSON.stringify({
      type: 'event_msg',
      timestamp: at,
      payload: {
        type: 'token_count',
        info: {
          total_token_usage: { input_tokens: input },
          last_token_usage: { input_tokens: input, output_tokens: 1 },
          model_context_window: size,
        },
      },
    })
  await writeFile(
    join(day, 'rollout-2026-12-01T10-00-00-good.jsonl'),
    [event('2026-12-01T10:00:10.000Z', 20_000, 258_000), event('2026-12-01T10:00:40.000Z', 31_000, 258_000)].join('\n'),
  )
  await writeFile(join(day, 'rollout-2026-12-01T10-00-00-over.jsonl'), event('2026-12-01T10:00:10.000Z', 300_000, 258_000))
  const { store } = await open()
  const recorder = new UsageRecorder(store, home)
  const codex = { ...turn, engine: 'codex' as const }
  expect((await recorder.record(codex, { nativeSessionId: 'good' })).measured).toEqual({ first: 20_000, last: 31_000 })
  expect((await recorder.record(codex, { nativeSessionId: 'over' })).measured).toEqual({ first: null, last: null })
  expect((await recorder.record({ ...turn, engine: 'agy' }, { nativeSessionId: 'any' })).measured).toEqual({ first: null, last: null })
  expect(
    (await recorder.record({ ...turn, engine: 'agy' }, { nativeSessionId: 'any', context: { used: 120_000, limit: 1_000_000 } })).measured,
  ).toEqual({ first: 120_000, last: 120_000 })
  expect((await recorder.record(codex, { nativeSessionId: 'good', context: { used: 5_000, limit: 258_000 } })).measured).toEqual({
    first: 20_000,
    last: 31_000,
  })
})
