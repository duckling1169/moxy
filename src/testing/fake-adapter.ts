import type { StopReason, WorkerStep } from '../contracts/api.js'
import type { Adapter, AdapterSession, EngineAdapters, SessionOptions, SessionUpdate, TurnResult } from '../engines/adapters/adapter.js'
import { inboxPart } from '../orchestrator/inbox.js'
import { pollUntil } from '../shared/deadline.js'
import { waitUntil } from './fixtures.js'

export type FakeTurnAnswer = Partial<TurnResult> & { output?: string; error?: string | null; nativeSessionId?: string | null }

export type FakeSessionRecord = {
  key: string
  options: SessionOptions
  resumeSessionId: string | null
  loaded: boolean
  prompts: string[]
  cancelled: boolean
  interrupts: number
  closed: boolean
}

type PendingPrompt = {
  resolve: (result: TurnResult) => void
  reject: (error: Error) => void
  onUpdate?: (update: SessionUpdate) => void
}

export type FakeAdapterOptions = {
  reply?: (text: string, record: FakeSessionRecord) => Promise<FakeTurnAnswer> | FakeTurnAnswer
  loadFails?: boolean
  interrupt?: 'stops' | 'ignores' | 'unsupported'
}

export class FakeAdapter implements Adapter, EngineAdapters {
  readonly records: FakeSessionRecord[] = []
  readonly activeSessions = new Set<string>()
  readonly orphanedSessions = new Set<string>()
  readonly steps = new Map<string, WorkerStep | null>()
  readonly runningSteps = new Set<string>()
  stopped = 0
  private readonly pending = new Map<string, PendingPrompt>()
  private sequence = 0

  constructor(private readonly options: FakeAdapterOptions = {}) {}

  forEngine(): Adapter {
    return this
  }

  async newSession(options: SessionOptions): Promise<AdapterSession> {
    return this.open(null, options)
  }

  async loadSession(nativeSessionId: string, options: SessionOptions): Promise<AdapterSession> {
    return this.open(nativeSessionId, options)
  }

  async latestStep(sessionKey: string): Promise<WorkerStep | null> {
    return this.steps.get(sessionKey) ?? null
  }

  async reconcileSessions(prefix: string): Promise<string[]> {
    const matched = [...this.activeSessions, ...this.orphanedSessions].filter(name => name.startsWith(prefix))
    for (const name of matched) {
      this.activeSessions.delete(name)
      this.orphanedSessions.delete(name)
      this.pending.get(name)?.reject(new Error(`Session '${name}' was stopped`))
      this.pending.delete(name)
    }
    return matched
  }

  async stop(): Promise<void> {
    this.stopped++
    for (const [key, pending] of this.pending.entries()) {
      pending.reject(new Error(`Session '${key}' was stopped`))
    }
    this.pending.clear()
    this.activeSessions.clear()
  }

  answer(key: string, result: FakeTurnAnswer = {}): void {
    const turn = this.pending.get(key)
    if (!turn) return
    this.pending.delete(key)
    turn.resolve(normalizeResult(result))
  }

  stream(key: string, text: string): void {
    this.pending.get(key)?.onUpdate?.({ kind: 'text', text })
  }

  fail(key: string, error: Error): void {
    const turn = this.pending.get(key)
    if (!turn) return
    this.pending.delete(key)
    turn.reject(error)
  }

  async turnStarted(key: string): Promise<void> {
    await waitUntil(() => this.pending.has(key))
    if (!this.pending.has(key)) throw new Error(`no turn started on ${key}`)
  }

  async promptCount(count: number): Promise<void> {
    await waitUntil(() => this.prompts().length >= count)
  }

  prompts(): { record: FakeSessionRecord; text: string }[] {
    return this.records.flatMap(record => record.prompts.map(text => ({ record, text })))
  }

  private async open(resumeSessionId: string | null, options: SessionOptions): Promise<AdapterSession> {
    const key = options.sessionKey ?? `session-${++this.sequence}`
    const loaded = resumeSessionId !== null && !this.options.loadFails
    const record: FakeSessionRecord = { key, options, resumeSessionId, loaded, prompts: [], cancelled: false, interrupts: 0, closed: false }
    this.records.push(record)
    this.activeSessions.add(key)
    const interrupt = this.options.interrupt ?? 'stops'
    return {
      id: loaded ? resumeSessionId : null,
      loaded,
      prompt: async (text, onUpdate) => {
        record.prompts.push(text)
        if (this.options.reply) {
          const answer = await this.options.reply(text, record)
          return normalizeResult(answer)
        }
        return new Promise<TurnResult>((resolve, reject) => {
          this.pending.set(key, { resolve, reject, ...(onUpdate ? { onUpdate } : {}) })
        })
      },
      cancel: async () => {
        record.cancelled = true
        this.activeSessions.delete(key)
        const pending = this.pending.get(key)
        if (pending) {
          this.pending.delete(key)
          pending.resolve({ stopReason: 'cancelled', output: '', error: 'stopped', nativeSessionId: null })
        }
      },
      ...(interrupt === 'unsupported'
        ? {}
        : {
            interrupt: async ({ stepWaitMs }) => {
              if (!(await pollUntil(() => !this.runningSteps.has(key), stepWaitMs, 5))) throw new Error('still inside a tool step')
              record.interrupts++
              if (interrupt === 'ignores') return
              const pending = this.pending.get(key)
              if (!pending) return
              this.pending.delete(key)
              pending.resolve({
                stopReason: 'cancelled',
                output: 'partial',
                error: 'stopped',
                nativeSessionId: resumeSessionId ?? `native-${key}`,
              })
            },
          }),
      latestStep: async () => this.steps.get(key) ?? null,
      close: async () => {
        record.closed = true
        this.activeSessions.delete(key)
      },
    }
  }
}

export function echoAdapter(): FakeAdapter {
  return new FakeAdapter({
    reply: text => ({ output: `You said: ${inboxPart(text)}`, error: null, nativeSessionId: 'native-1' }),
  })
}

function normalizeResult(answer: FakeTurnAnswer): TurnResult {
  const stopReason: StopReason = answer.stopReason ?? 'end_turn'
  return {
    stopReason,
    output: answer.output ?? '',
    ...(answer.progress ? { progress: answer.progress } : {}),
    error: answer.error ?? null,
    nativeSessionId: answer.nativeSessionId ?? null,
    ...(answer.context ? { context: answer.context } : {}),
    ...(answer.usage ? { usage: answer.usage } : {}),
  }
}
