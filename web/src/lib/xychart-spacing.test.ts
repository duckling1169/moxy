import { describe, expect, it } from 'vitest'

import { evenlySpaceXyChart } from './xychart-spacing'

const chart = (axis: string, line: string) => `xychart-beta\n  title "Loss"\n  x-axis ${axis}\n  y-axis "loss" 0 --> 10\n  line ${line}`

describe('evenlySpaceXyChart', () => {
  it('resamples uneven numeric x values onto an even grid that keeps every point', () => {
    const out = evenlySpaceXyChart(chart('[-3, -2, -1, 0, 1, 2, 2.4, 3]', '[9, 4, 1, 0, 1, 4, 5.76, 9]'))
    expect(out).toContain('x-axis -3 --> 3')
    const values = /line \[(.*)\]/.exec(out)?.[1]?.split(', ').map(Number) ?? []
    expect(values).toHaveLength(31)
    expect(values[0]).toBe(9)
    expect(values[27]).toBe(5.76)
    expect(values.at(-1)).toBe(9)
  })

  it('uses the common step of the x values, or a fine grid when there is none', () => {
    const out = evenlySpaceXyChart(chart('"x" [-4, -3.6, -2, 0, 2, 3, 4]', '"loss" [16, 12.96, 4, 0, 4, 9, 16]'))
    expect(out).toContain('x-axis "x" -4 --> 4')
    const values = /line "loss" \[(.*)\]/.exec(out)?.[1]?.split(', ').map(Number) ?? []
    expect(values).toHaveLength(41)
    expect(values[2]).toBe(12.96)
    expect(values[20]).toBe(0)
    const fine = /line \[(.*)\]/.exec(evenlySpaceXyChart(chart('[0, 0.123456, 1]', '[0, 1, 2]')))?.[1]?.split(', ')
    expect(fine).toHaveLength(121)
  })

  it('leaves even, categorical, bar and non-xychart sources unchanged', () => {
    const even = chart('[0, 1, 2, 3]', '[0, 1, 4, 9]')
    const categorical = chart('[jan, feb, apr]', '[1, 2, 3]')
    const bars = `${chart('[0, 1, 3]', '[1, 2, 3]')}\n  bar [1, 2, 3]`
    for (const source of [even, categorical, bars, 'flowchart LR\n  A --> B']) expect(evenlySpaceXyChart(source)).toBe(source)
  })
})
