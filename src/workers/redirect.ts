import type { TurnDiagnostics } from '../contracts/api.js'
import { engineSpec } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import type { AdapterSession } from '../engines/adapters/adapter.js'
import { pollUntil, settlesWithin } from '../shared/deadline.js'
import type { TurnEnding, TurnRef } from './store.js'

export const REDIRECT_ERROR = 'Interrupted by a redirect'

const FAILED_INTERRUPT_SETTLE_MS = 500

export type RedirectTimings = { stepWaitMs: number | undefined; settleMs: number | undefined }

const DEFAULT_STEP_WAIT_MS = 120_000
const DEFAULT_SETTLE_MS = 15_000

export type RedirectHost = {
  engine(workerId: string): Engine
  running(workerId: string): boolean
  currentTurn(workerId: string): TurnRef
  session(workerId: string): AdapterSession | undefined
  settled(workerId: string): Promise<void>
  abandon(turn: TurnRef, session: AdapterSession, error: string): void
}

const keyOf = (turn: TurnRef) => `${turn.workerId}:${turn.number}`

export class Redirector {
  private readonly marked = new Set<string>()
  private readonly queues = new Map<string, Promise<void>>()

  private readonly timings: { stepWaitMs: number; settleMs: number }

  constructor(
    private readonly host: RedirectHost,
    timings: RedirectTimings,
  ) {
    this.timings = { stepWaitMs: timings.stepWaitMs ?? DEFAULT_STEP_WAIT_MS, settleMs: timings.settleMs ?? DEFAULT_SETTLE_MS }
  }

  queue<T>(workerId: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(workerId) ?? Promise.resolve()).then(work)
    const tail = run.then(
      () => undefined,
      () => undefined,
    )
    this.queues.set(workerId, tail)
    void tail.then(() => {
      if (this.queues.get(workerId) === tail) this.queues.delete(workerId)
    })
    return run
  }

  consume(turn: TurnRef): boolean {
    return this.marked.delete(keyOf(turn))
  }

  async stopRunningTurn(workerId: string): Promise<void> {
    if (!this.host.running(workerId)) return
    const turn = this.host.currentTurn(workerId)
    const name = engineSpec(this.host.engine(workerId)).name
    const session = await this.openSession(workerId, name)
    if (!session) return
    if (!session.interrupt)
      throw new Error(`${name} cannot be stopped at a tool step, so it was not redirected; wait for its turn or use worker_stop`)
    this.marked.add(keyOf(turn))
    try {
      await session.interrupt({ stepWaitMs: this.timings.stepWaitMs })
    } catch (error) {
      if (!(await settlesWithin(this.host.settled(workerId), FAILED_INTERRUPT_SETTLE_MS))) this.marked.delete(keyOf(turn))
      throw error
    }
    if (await settlesWithin(this.host.settled(workerId), this.timings.settleMs)) {
      this.marked.delete(keyOf(turn))
      return
    }
    const message = `${name} did not stop within ${this.timings.settleMs} ms of the redirect; its session was closed and the turn recorded as interrupted. Send the message again`
    this.host.abandon(turn, session, message)
    throw new Error(message)
  }

  private async openSession(workerId: string, name: string): Promise<AdapterSession | undefined> {
    await pollUntil(() => this.host.session(workerId) !== undefined || !this.host.running(workerId), this.timings.stepWaitMs)
    const session = this.host.session(workerId)
    if (!session && this.host.running(workerId))
      throw new Error(`${name} has not opened its session yet, so it was not redirected; try again shortly`)
    return session
  }
}

const EMPTY: TurnDiagnostics = { stopReason: null, toolStepCount: 0, toolSteps: [], warnings: [] }

export function withEnder(ending: TurnEnding, redirected: boolean): TurnEnding {
  const diagnostics: TurnDiagnostics = { ...(ending.diagnostics ?? EMPTY), endedBy: redirected ? 'redirect' : 'engine' }
  return redirected ? { ...ending, status: 'cancelled', error: REDIRECT_ERROR, diagnostics } : { ...ending, diagnostics }
}

export function abandonedEnding(error: string): TurnEnding {
  return { status: 'cancelled', output: null, error, diagnostics: { ...EMPTY, endedBy: 'redirect', stopReason: 'cancelled' } }
}
