import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Limit } from '../../contracts/api.js'
import type { LimitEngine, LimitReaders } from './readers.js'
import { Limits } from './service.js'

const START = Date.parse('2026-11-17T22:00:00Z')
const cleanups: string[] = []
afterEach(async () => {
  for (const dir of cleanups.splice(0)) await rm(dir, { recursive: true, force: true, maxRetries: 5 })
})

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'moxy-limits-test-'))
  cleanups.push(dir)
  const answers: Partial<Record<LimitEngine, Limit[] | Error>> = {}
  const calls: LimitEngine[] = []
  const read = (engine: LimitEngine) => async () => {
    calls.push(engine)
    const answer = answers[engine]
    if (answer instanceof Error) throw answer
    return answer ?? null
  }
  const readers: LimitReaders = { codex: read('codex'), agy: read('agy'), claude: read('claude') }
  const clock = { now: START }
  const open = () => Limits.open({ path: join(dir, 'limits.json'), readers, now: () => clock.now })
  return { limits: await open(), open, readers, answers, calls, clock }
}

const reading = (): Limit[] => [
  {
    name: '5h',
    usedPercent: 91,
    resetsAt: new Date(START + 3600_000).toISOString(),
    observedAt: new Date(START).toISOString(),
    stale: false,
  },
]

describe('Limits', () => {
  it('refreshes only free engines by default and deduplicates overlapping reads', async () => {
    const { limits, calls } = await setup()
    await Promise.all([limits.refresh(), limits.refresh()])
    expect(calls.sort()).toEqual(['agy', 'codex'])
    expect(limits.snapshot().find(entry => entry.engine === 'claude')).toMatchObject({ limits: [], checkedAt: null })
  })

  it('persists readings and preserves recorded limits as stale when resets pass or a read fails', async () => {
    const { limits, answers, clock, open } = await setup()
    answers.codex = reading()
    await limits.refresh(['codex'])
    expect((await open()).snapshot()[0]?.limits[0]?.usedPercent).toBe(91)
    clock.now += 2 * 3600_000
    expect(limits.snapshot()[0]?.limits[0]).toMatchObject({ usedPercent: 91, stale: true })
    answers.codex = new Error('not signed in')
    await limits.refresh(['codex'])
    expect(limits.snapshot()[0]).toMatchObject({ error: 'not signed in', limits: [{ usedPercent: 91, stale: true }] })
  })

  it('keeps the last reading stale through an upstream outage and clears the flag on recovery', async () => {
    const { limits, answers } = await setup()
    answers.codex = reading()
    await limits.refresh(['codex'])
    answers.codex = new Error('codex account/rateLimits/read: GET /usage failed: 503 Service Unavailable')
    await limits.refresh(['codex'])
    expect(limits.snapshot()[0]).toMatchObject({ temporary: true, limits: [{ stale: true, usedPercent: 91 }] })
    answers.codex = reading()
    await limits.refresh(['codex'])
    expect(limits.snapshot()[0]).toMatchObject({ temporary: false, error: null, limits: [{ stale: false }] })
  })

  it('does not treat a sign-in failure as a temporary outage', async () => {
    const { limits, answers } = await setup()
    answers.codex = new Error('GET /usage failed: 401 Unauthorized')
    await limits.refresh(['codex'])
    expect(limits.snapshot()[0]).toMatchObject({ temporary: false, error: 'GET /usage failed: 401 Unauthorized' })
  })

  it('reports empty readings and emits busy state before and after a read', async () => {
    const { limits } = await setup()
    const busy: (boolean | undefined)[] = []
    limits.on('change', state => busy.push(state[0]?.busy))
    await limits.refresh(['codex'])
    expect(busy).toEqual([true, false])
    expect(limits.snapshot()[0]?.error).toBe('Codex reported no limits')
  })

  it('refreshes all engines on its timer, can disable it, and never probes Claude after a turn', async () => {
    const { limits, calls, clock } = await setup()
    vi.useFakeTimers()
    try {
      limits.startTimer(300_000)
      await vi.advanceTimersByTimeAsync(0)
      await limits.idle()
      expect(calls).toEqual([])
      await vi.advanceTimersByTimeAsync(300_000)
      await limits.idle()
      expect(calls.sort()).toEqual(['agy', 'codex'])
      limits.startTimer(0)
      await vi.advanceTimersByTimeAsync(300_000)
      expect(calls).toHaveLength(2)
      limits.afterTurn('claude')
      limits.afterTurn('unknown')
      limits.afterTurn('codex')
      await limits.idle()
      limits.afterTurn('codex')
      clock.now += 61_000
      limits.afterTurn('codex')
      await limits.idle()
      expect(calls.slice(2)).toEqual(['codex', 'codex'])
      await limits.refresh(['claude'])
      expect(calls.at(-1)).toBe('claude')
      await limits.close()
      limits.afterTurn('codex')
      expect(calls).toHaveLength(5)
    } finally {
      limits.stopTimer()
      vi.useRealTimers()
    }
  })
})
