import { describe, expect, it } from 'vitest'

import type { EngineLimits } from '../contracts/api.js'
import type { Engine } from '../contracts/engines.js'
import { isLimitFailure, recoveryFor } from './recovery.js'

const RESET = '2099-11-19T12:00:00.000Z'
const reading = (engine: Engine, usedPercent: number, overrides: Partial<EngineLimits> = {}): EngineLimits => ({
  engine,
  checkedAt: '2099-11-19T11:00:00.000Z',
  error: null,
  busy: false,
  limits: [{ name: '5h', usedPercent, stale: false, resetsAt: RESET, observedAt: '2099-11-19T11:00:00.000Z' }],
  ...overrides,
})

describe('engine limit recovery', () => {
  it.each([
    'rate_limit_exceeded',
    'HTTP 429: Too Many Requests',
    'You have hit your usage limit',
    'usage_limit_reached',
    'usageLimitExceeded',
    "You've hit your limit",
    'quota exhausted',
    'insufficient_quota',
    'RESOURCE_EXHAUSTED',
  ])('classifies official engine exhaustion errors: %s', error => {
    expect(recoveryFor({ engine: 'codex', error, limits: [reading('claude', 30)], available: () => true })).toEqual({
      engine: 'codex',
      resetsAt: null,
      suggested: { engine: 'claude', model: null, effort: null },
      reason: error,
    })
  })

  it.each([
    'the model refused to continue',
    'the reply reached its token limit',
    'context length exceeded',
    'File not found',
    'stopped',
    'HTTP 401: Unauthorized',
  ])('does not suggest limit recovery for other failures: %s', error => {
    expect(recoveryFor({ engine: 'codex', error, limits: [], available: () => true })).toBeNull()
  })

  it('uses only fresh exhausted limits and waits for every exhausted limit to reset', () => {
    const exhausted = reading('codex', 100)
    const first = exhausted.limits[0]
    if (!first) throw new Error('Expected initial limit')
    exhausted.limits.push({ ...first, name: 'week', resetsAt: '2099-11-25T12:00:00.000Z' })
    expect(recoveryFor({ engine: 'codex', error: null, limits: [exhausted], available: () => false })).toMatchObject({
      engine: 'codex',
      resetsAt: '2099-11-25T12:00:00.000Z',
      suggested: null,
    })
    exhausted.limits.forEach(entry => {
      entry.stale = true
    })
    expect(recoveryFor({ engine: 'codex', error: null, limits: [exhausted], available: () => true })).toBeNull()
    expect(
      recoveryFor({ engine: 'codex', error: null, limits: [reading('codex', 100, { error: 'refresh failed' })], available: () => true }),
    ).toBeNull()
  })

  it('prefers known available installed orchestrators and falls back to installed unknown limits', () => {
    const current = reading('codex', 100)
    const claude = reading('claude', 10)
    const claudeLimit = claude.limits[0]
    if (!claudeLimit) throw new Error('Expected claude limit')
    claude.limits.push({ ...claudeLimit, name: 'week', usedPercent: 100 })
    const stale = reading('agy', 10)
    if (stale.limits[0]) stale.limits[0].stale = true
    expect(
      recoveryFor({
        engine: 'codex',
        error: 'rate limited',
        limits: [current, claude, stale],
        available: () => true,
      })?.suggested,
    ).toEqual({
      engine: 'agy',
      model: null,
      effort: null,
    })
    expect(
      recoveryFor({
        engine: 'codex',
        error: 'rate limited',
        limits: [current, reading('claude', 10), reading('agy', 20)],
        available: engine => engine !== 'claude',
      })?.suggested,
    ).toEqual({ engine: 'agy', model: null, effort: null })
  })

  it('does not treat model-specific buckets as whole-engine exhaustion', () => {
    const claude = reading('claude', 20)
    const claudeLimit = claude.limits[0]
    if (!claudeLimit) throw new Error('Expected claude limit')
    claude.limits.push({ ...claudeLimit, name: 'opus', usedPercent: 100 })
    expect(recoveryFor({ engine: 'claude', error: null, limits: [claude], available: () => true })).toBeNull()
    expect(recoveryFor({ engine: 'codex', error: 'rate limited', limits: [claude], available: () => true })?.suggested?.engine).toBe(
      'claude',
    )
  })

  it('prefers fresh known headroom over an earlier unknown engine', () => {
    expect(
      recoveryFor({ engine: 'codex', error: 'rate limited', limits: [reading('agy', 20)], available: () => true })?.suggested?.engine,
    ).toBe('agy')
  })

  it('ranks fallbacks by remaining headroom, breaks ties by codex then claude then agy, and honors exclusions', () => {
    const suggest = (limits: EngineLimits[], exclude: Engine[] = []) =>
      recoveryFor({ engine: 'agy', error: 'rate limited', limits, available: () => true, exclude })?.suggested?.engine
    expect(suggest([reading('codex', 70), reading('claude', 30)])).toBe('claude')
    expect(suggest([reading('codex', 40), reading('claude', 40)])).toBe('codex')
    expect(suggest([reading('codex', 40), reading('claude', 40)], ['codex'])).toBe('claude')
    expect(suggest([reading('codex', 100), reading('claude', 100)])).toBeUndefined()
  })

  it.each(["You've hit your usage limit. Try again at 2:33 PM.", "You've hit your 5-hour limit", 'You have hit the weekly limit'])(
    'recognizes engine limit messages: %s',
    text => {
      expect(isLimitFailure(text)).toBe(true)
    },
  )

  it('ignores ordinary failures', () => {
    expect(isLimitFailure('Internal error')).toBe(false)
    expect(isLimitFailure(null)).toBe(false)
  })

  it('ignores passed reset times even if a cached flag was not updated', () => {
    const past = reading('codex', 100)
    if (past.limits[0]) past.limits[0].resetsAt = '2000-01-01T00:00:00.000Z'
    expect(recoveryFor({ engine: 'codex', error: null, limits: [past], available: () => true })).toBeNull()
  })
})
