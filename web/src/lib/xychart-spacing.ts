const MAX_POINTS = 241
const FINE_STEPS = 120
const DECIMAL_SCALE = 10_000
const EPSILON = 1e-6

const X_AXIS = /^(\s*x-axis\s*(?:"[^"]*"|[^\s[\]"]+)?\s*)\[([^\]]*)\]\s*$/
const LINE_SERIES = /^(\s*line\s*(?:"[^"]*"\s*)?)\[([^\]]*)\]\s*$/

function parseNumbers(list: string): number[] | null {
  const values = list.split(',').map(item => Number(item.trim().replace(/^"|"$/g, '')))
  return values.every(Number.isFinite) ? values : null
}

function isIncreasing(xs: number[]): boolean {
  return xs.every((x, index) => index === 0 || x > (xs[index - 1] ?? x))
}

function isEven(xs: number[]): boolean {
  const step = (last(xs) - item(xs, 0)) / (xs.length - 1)
  return xs.every((x, index) => Math.abs(x - (item(xs, 0) + index * step)) < EPSILON * Math.max(1, Math.abs(step)))
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

function commonStepCount(xs: number[]): number {
  const scaled = xs.map(x => Math.round(x * DECIMAL_SCALE))
  if (scaled.some((value, index) => Math.abs(value - (xs[index] ?? 0) * DECIMAL_SCALE) > EPSILON * DECIMAL_SCALE)) return Infinity
  const first = scaled[0] ?? 0
  const step = scaled.reduce((acc, value) => gcd(acc, value - first), 0)
  return ((scaled.at(-1) ?? first) - first) / step
}

function gridFor(xs: number[]): number[] {
  const first = item(xs, 0)
  const span = last(xs) - first
  const steps = commonStepCount(xs)
  const points = steps < MAX_POINTS ? steps + 1 : FINE_STEPS + 1
  return Array.from({ length: points }, (_, index) => first + (span * index) / (points - 1))
}

function interpolate(xs: number[], ys: number[], x: number): number {
  const right = Math.max(
    1,
    xs.findIndex(value => value >= x - EPSILON),
  )
  const x0 = item(xs, right - 1)
  const x1 = item(xs, right)
  const y0 = item(ys, right - 1)
  const y1 = item(ys, right)
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}

const item = (values: number[], index: number) => values[index] ?? 0
const last = (values: number[]) => item(values, values.length - 1)
const round = (value: number) => Number(value.toFixed(4))

/**
 * Mermaid's xychart spaces points evenly whatever their x values. When a line chart has numeric
 * x values with uneven gaps, resample its lines onto an even grid and use a numeric x-axis range.
 */
export function evenlySpaceXyChart(source: string): string {
  const lines = source.split('\n')
  if (!/^\s*xychart(-beta)?\b/.test(lines.find(line => line.trim()) ?? '')) return source
  if (lines.some(line => /^\s*bar\b/.test(line))) return source

  const axisIndex = lines.findIndex(line => X_AXIS.test(line))
  const axis = lines[axisIndex]?.match(X_AXIS)
  const xs = axis?.[2] ? parseNumbers(axis[2]) : null
  if (!axis || !xs || xs.length < 3 || !isIncreasing(xs) || isEven(xs)) return source

  const series = lines.map(line => line.match(LINE_SERIES))
  const parsed = series.map(match => (match?.[2] ? parseNumbers(match[2]) : null))
  if (!parsed.some(Boolean) || series.some((match, index) => match && parsed[index]?.length !== xs.length)) return source

  const grid = gridFor(xs)
  return lines
    .map((line, index) => {
      if (index === axisIndex) return `${axis[1]}${round(item(xs, 0))} --> ${round(last(xs))}`
      const ys = parsed[index]
      const prefix = series[index]?.[1]
      if (!ys || prefix === undefined) return line
      return `${prefix}[${grid.map(x => round(interpolate(xs, ys, x))).join(', ')}]`
    })
    .join('\n')
}
