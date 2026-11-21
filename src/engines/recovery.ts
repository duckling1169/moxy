import type { EngineLimits, Limit, Recovery } from '../contracts/api.js'
import { engineSpec, ORCHESTRATOR_ENGINES } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'

const LIMIT_FAILURE =
  /\b(?:429|too many requests|rate[\s_-]*limit(?:ed|[\s_-]*(?:exceeded|reached|error))?|usage[\s_-]*limit(?:[\s_-]*(?:exceeded|reached))?|hit your limit|insufficient[\s_-]*quota|resource[\s_-]*exhausted|quota[\s_-]*(?:exhausted|exceeded|reached)|exceeded(?:\s+\w+){0,3}\s+quota)\b/i

export function recoveryFor({
  engine,
  error,
  limits,
  available,
}: {
  engine: Engine
  error: string | null
  limits: readonly EngineLimits[]
  available: (engine: Engine) => boolean
}): Recovery | null {
  const now = Date.now()
  const active = engineLimits(engine, limits)
  const exhausted = active.filter(entry => spent(entry, now))
  if (!exhausted.length && (!error || !LIMIT_FAILURE.test(error))) return null
  const candidates = ORCHESTRATOR_ENGINES.filter(candidate => candidate !== engine && available(candidate)).filter(
    candidate => !engineLimits(candidate, limits).some(entry => spent(entry, now)),
  )
  const knownAvailable = candidates.find(candidate => {
    const entries = engineLimits(candidate, limits)
    return entries.length > 0 && entries.every(entry => fresh(entry, now) && entry.usedPercent < 100)
  })
  const fallback = knownAvailable ?? candidates[0]
  const resetTimes = exhausted.map(entry => entry.resetsAt).filter((value): value is string => value !== null)
  const resetsAt =
    exhausted.length > 0 && resetTimes.length === exhausted.length
      ? (resetTimes.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null)
      : null
  return {
    engine,
    resetsAt,
    suggested: fallback ? { engine: fallback, model: null, effort: null } : null,
    reason: error ?? `${engineSpec(engine).name} has no remaining limit in its current window`,
  }
}

function engineLimits(engine: Engine, readings: readonly EngineLimits[]): Limit[] {
  const reading = readings.find(item => item.engine === engine)
  return reading && !reading.error ? reading.limits.filter(entry => entry.name === '5h' || entry.name === 'week') : []
}

function spent(entry: Limit, now: number): boolean {
  return fresh(entry, now) && entry.usedPercent >= 100
}

function fresh(entry: Limit, now: number): boolean {
  return (
    !entry.stale &&
    Number.isFinite(entry.usedPercent) &&
    entry.usedPercent >= 0 &&
    entry.usedPercent <= 100 &&
    (entry.resetsAt === null || Date.parse(entry.resetsAt) > now)
  )
}
