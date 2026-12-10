import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'

import type { EngineLimits, Limit } from '../../contracts/api.js'
import { engineSpec } from '../../contracts/engines.js'
import { errorText } from '../../shared/errors.js'
import { writeFileAtomic } from '../../shared/files.js'
import { LIMIT_ENGINES } from './readers.js'
import type { LimitEngine, LimitReaders } from './readers.js'
import { isTransientUsageError } from './transient.js'

type Reading = { limits: Limit[]; checkedAt: string | null; error: string | null }
type Saved = { engines?: Partial<Record<LimitEngine, Reading>> }
export type LimitsOptions = { path: string; readers: LimitReaders; now?: () => number }

export const FREE_LIMIT_ENGINES: readonly LimitEngine[] = ['codex', 'agy']

export class Limits extends EventEmitter<{ change: [EngineLimits[]] }> {
  private readonly state = new Map<LimitEngine, Reading>()
  private readonly inFlight = new Map<LimitEngine, Promise<void>>()
  private readonly lastAuto = new Map<LimitEngine, number>()
  private readonly now: () => number
  private timer: ReturnType<typeof setInterval> | null = null
  private saving: Promise<void> = Promise.resolve()
  private closed = false

  private constructor(private readonly options: LimitsOptions) {
    super()
    this.now = options.now ?? Date.now
    for (const engine of LIMIT_ENGINES) this.state.set(engine, { limits: [], checkedAt: null, error: null })
  }

  static async open(options: LimitsOptions): Promise<Limits> {
    const limits = new Limits(options)
    const saved: Saved | null = await readFile(options.path, 'utf8')
      .then(text => JSON.parse(text) as Saved)
      .catch(() => null)
    for (const engine of LIMIT_ENGINES) {
      const reading = saved?.engines?.[engine]
      if (!reading || !Array.isArray(reading.limits)) continue
      limits.state.set(engine, {
        limits: reading.limits.filter(validLimit),
        checkedAt: typeof reading.checkedAt === 'string' ? reading.checkedAt : null,
        error: typeof reading.error === 'string' ? reading.error : null,
      })
    }
    return limits
  }

  private reading(engine: LimitEngine): Reading {
    return this.state.get(engine) ?? { limits: [], checkedAt: null, error: null }
  }

  snapshot(): EngineLimits[] {
    const now = this.now()
    return LIMIT_ENGINES.map(engine => {
      const reading = this.reading(engine)
      return {
        engine,
        limits: reading.limits.map(entry => ({
          ...entry,
          stale: entry.stale || reading.error !== null || (entry.resetsAt !== null && Date.parse(entry.resetsAt) <= now),
        })),
        checkedAt: reading.checkedAt,
        error: reading.error,
        temporary: isTransientUsageError(reading.error),
        busy: this.inFlight.has(engine),
      }
    })
  }

  async refresh(engines: readonly LimitEngine[] = FREE_LIMIT_ENGINES): Promise<EngineLimits[]> {
    if (!this.closed) await Promise.all(engines.map(engine => this.read(engine)))
    return this.snapshot()
  }

  afterTurn(engine: string): void {
    const target = FREE_LIMIT_ENGINES.find(candidate => candidate === engine)
    if (!target || this.closed) return
    const now = this.now()
    if (now - (this.lastAuto.get(target) ?? -Infinity) < 60_000) return
    this.lastAuto.set(target, now)
    void this.read(target)
  }

  startTimer(ms: number): void {
    this.stopTimer()
    if (ms <= 0 || this.closed) return
    this.timer = setInterval(() => void this.refresh(FREE_LIMIT_ENGINES), ms)
    this.timer.unref()
  }

  stopTimer(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async idle(): Promise<void> {
    await Promise.all(this.inFlight.values())
    await this.saving
  }

  async close(): Promise<void> {
    this.closed = true
    this.stopTimer()
    await this.idle()
  }

  private read(engine: LimitEngine): Promise<void> {
    const running = this.inFlight.get(engine)
    if (running) return running
    const work = Promise.resolve()
      .then(async () => {
        const previous = this.reading(engine)
        try {
          const limits = await this.options.readers[engine]()
          const checkedAt = new Date(this.now()).toISOString()
          this.state.set(
            engine,
            limits
              ? { limits, checkedAt, error: null }
              : { ...previous, checkedAt, error: `${engineSpec(engine).name} reported no limits` },
          )
        } catch (error) {
          this.state.set(engine, { ...previous, checkedAt: new Date(this.now()).toISOString(), error: errorText(error) })
        }
      })
      .finally(async () => {
        this.inFlight.delete(engine)
        const data = `${JSON.stringify({ engines: Object.fromEntries(this.state) }, null, 2)}\n`
        this.saving = this.saving.then(() => writeFileAtomic(this.options.path, data)).catch(() => undefined)
        await this.saving
        this.emit('change', this.snapshot())
      })
    this.inFlight.set(engine, work)
    this.emit('change', this.snapshot())
    return work
  }
}

function validLimit(value: unknown): value is Limit {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Partial<Limit>
  return (
    typeof entry.name === 'string' &&
    typeof entry.usedPercent === 'number' &&
    Number.isFinite(entry.usedPercent) &&
    entry.usedPercent >= 0 &&
    entry.usedPercent <= 100 &&
    (entry.resetsAt === null || (typeof entry.resetsAt === 'string' && Number.isFinite(Date.parse(entry.resetsAt)))) &&
    (entry.observedAt === null || (typeof entry.observedAt === 'string' && Number.isFinite(Date.parse(entry.observedAt)))) &&
    typeof entry.stale === 'boolean'
  )
}
