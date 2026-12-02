import { describe, expect, it } from 'vitest'

import type { Limit } from '@contracts/api'
import { resetDateTime } from '../lib/format'
import { observation, orderedLimits, quotaBarClass, quotaTone, remainingText } from './limits-format'

const sample = (usedPercent: number, name = '5h'): Limit => ({
  name,
  usedPercent,
  resetsAt: null,
  stale: false,
  observedAt: null,
})

describe('limits formatting and quota tones', () => {
  it('includes the local date even for a reset today', () => {
    const today = new Date()
    const expected = today.toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
    expect(resetDateTime(today.toISOString())).toBe(expected)
  })

  it.each([null, '1970-01-01T00:00:00Z', '1999-12-31T23:59:59Z', 'invalid'])('hides unknown reset %s', resetsAt => {
    expect(observation({ ...sample(10), resetsAt })).toContain('Resets unknown')
  })

  it('colors remaining quota <=10% destructive, <=25% warning, and >25% default', () => {
    expect(quotaTone(sample(95), false)).toBe('destructive')
    expect(quotaTone(sample(90), false)).toBe('destructive')
    expect(quotaTone(sample(80), false)).toBe('warning')
    expect(quotaTone(sample(75), false)).toBe('warning')
    expect(quotaTone(sample(74), false)).toBe('default')
    expect(quotaBarClass(sample(92), false)).toBe('bg-destructive')
    expect(quotaBarClass(sample(80), false)).toBe('bg-warning')
    expect(quotaBarClass(sample(40), false)).toBe('bg-success')
  })

  it('keeps last known percentage text when offline and dims its tone', () => {
    const reading = sample(35)
    expect(remainingText(reading)).toBe('65%')
    expect(quotaTone(reading, true)).toBe('faint')
    expect(quotaBarClass(reading, true)).toBe('bg-faint/50')
    expect(remainingText(undefined)).toBe('—')
  })

  it('orders 5h then week before extra windows', () => {
    const ordered = orderedLimits([sample(10, 'opus'), sample(20, 'week'), sample(30, '5h')])
    expect(ordered.map(item => item.name)).toEqual(['5h', 'week', 'opus'])
  })
})
