import { randomBytes } from 'node:crypto'

import type { Turn, TurnSender, Worker, WorkerActivity, WorkerChanges, WorkerDetail, WorkerPage, WorktreeDiff } from '../contracts/api.js'
import { isEngine } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import { WORKTREE_IDENTITY_ERROR } from '../repos/checkout.js'
import { WORKER_SESSION_OPTIONS, briefText, workspacePrompt } from './prompt.js'
import type { WorkerBrief } from './prompt.js'
import { trackDelivery } from './delivery.js'
import { Redirector, abandonedEnding, withEnder } from './redirect.js'
import { workableFolder } from './folder.js'
import { endingFromReply } from './turn-ending.js'
import type { AdapterSession, EngineAdapters, SessionOptions } from '../engines/adapters/adapter.js'
import { engineUnavailable } from '../engines/specs.js'
import type { UsageRecorder } from '../usage/recorder.js'
import type { WorktreeFacts, Worktrees } from '../repos/worktrees.js'
import { now } from '../shared/clock.js'
import type { Skill } from '../shared/skills.js'
import { errorText } from '../shared/errors.js'
import type { Log } from '../shared/log.js'
import type { TurnEnding, TurnRef, WorkerStore } from './store.js'

export type StartWorkerInput = WorkerBrief & {
  taskId?: string
  folder: string
  engine: Engine
  skills?: Skill[]
  model?: string
  effort?: string
}

export type WorkerResult = {
  worker: Worker
  turns: Turn[]
  facts: WorktreeFacts | null
  diff: WorktreeDiff | null
}

export type Reconciliation = { interruptedTurns: TurnRef[]; orphanedSessions: string[] }

export type WorkersOptions = {
  store: WorkerStore
  adapters: Pick<EngineAdapters, 'forEngine' | 'reconcileSessions'>
  worktrees: Worktrees
  protectedFolders: readonly string[]
  isInstalled: (engine: Engine) => boolean
  log: Log
  turnTimeoutMs?: number
  redirectStepWaitMs?: number
  redirectSettleMs?: number
  usage?: UsageRecorder
  mcp?: () => { url: string; token: string }
  onTurnEnded?: (worker: Worker, turn: Turn) => void
}

const SESSION_PREFIX = 'moxy-w-'
const DEFAULT_TURN_TIMEOUT_MS = 3 * 24 * 60 * 60_000
const WORKTREE_SETUP_ERROR = 'could not create the worktree: '

export class Workers {
  private readonly inFlight = new Map<string, Promise<void>>()
  private readonly sessions = new Map<string, AdapterSession>()
  private readonly busyWorkers = new Set<string>()
  private readonly redirector: Redirector

  constructor(private readonly options: WorkersOptions) {
    this.redirector = new Redirector(
      {
        engine: id => this.store.mustGet(id).engine,
        running: id => this.inFlight.has(id),
        currentTurn: id => ({ workerId: id, number: this.store.mustGet(id).turnCount }),
        session: id => this.sessions.get(id),
        settled: id => this.settled(id),
        abandon: (turn, session, error) => this.abandon(turn, session, error),
      },
      { stepWaitMs: options.redirectStepWaitMs, settleMs: options.redirectSettleMs },
    )
  }

  private get store(): WorkerStore {
    return this.options.store
  }

  async start(input: StartWorkerInput): Promise<Worker> {
    const brief = { title: input.title.trim(), why: input.why.trim(), task: input.task.trim(), check: input.check.trim() }
    for (const [field, value] of Object.entries(brief)) if (!value) throw new Error(`${field} is required`)
    const prompt = briefText(brief, input.skills ?? [])
    if (!this.options.isInstalled(input.engine)) throw new Error(engineUnavailable(input.engine))
    const folder = await workableFolder(input.folder, this.options.protectedFolders)
    const id = randomBytes(4).toString('hex')
    const { title, why } = brief
    const repo = await this.options.worktrees.repoOf(folder)
    const planned = repo ? await this.options.worktrees.plan(repo, { engine: input.engine, title, id }) : null

    const worker = this.store.create(
      {
        id,
        taskId: input.taskId ?? null,
        title,
        why,
        engine: input.engine,
        model: input.model ?? null,
        effort: input.effort ?? null,
        folder,
        cwd: planned?.path ?? folder,
        repo: planned && { root: planned.repoRoot, branch: planned.branch, base: planned.base, baseCommit: planned.baseCommit },
      },
      prompt,
    )
    if (planned) {
      try {
        await this.options.worktrees.add(planned)
      } catch (error) {
        const turn = { workerId: id, number: 1 }
        this.store.endTurn(turn, { status: 'failed', output: null, error: WORKTREE_SETUP_ERROR + errorText(error) })
        this.announce(turn)
        throw error
      }
    }
    this.runInBackground(worker, { workerId: id, number: 1 }, prompt)
    return this.store.mustGet(id)
  }

  async whileIdle<T>(id: string, work: () => Promise<T>): Promise<T> {
    if (this.inFlight.has(id)) throw new Error(`worker ${id} is still finishing its last turn; send it with interrupt to redirect it`)
    if (this.busyWorkers.has(id)) throw new Error(`worker ${id} is already starting a turn or merging`)
    this.busyWorkers.add(id)
    try {
      return await work()
    } finally {
      this.busyWorkers.delete(id)
    }
  }

  message(id: string, text: string, sender: TurnSender = 'moxy'): Promise<Worker> {
    return this.whileIdle(id, () => this.startMessage(id, text, sender))
  }

  redirect(id: string, text: string, sender: TurnSender = 'moxy'): Promise<Worker> {
    return this.redirector.queue(id, () => this.redirectNow(id, text, sender))
  }

  private async redirectNow(id: string, text: string, sender: TurnSender): Promise<Worker> {
    if (this.busyWorkers.has(id)) throw new Error(`worker ${id} is merging or starting a turn; redirect it after that is done`)
    this.busyWorkers.add(id)
    try {
      await this.redirector.stopRunningTurn(id)
      return await this.startMessage(id, text, sender)
    } finally {
      this.busyWorkers.delete(id)
    }
  }

  private abandon(turn: TurnRef, session: AdapterSession, error: string): void {
    this.store.endTurn(turn, abandonedEnding(error))
    if (this.sessions.get(turn.workerId) === session) this.sessions.delete(turn.workerId)
    this.inFlight.delete(turn.workerId)
    void session.cancel().catch(() => undefined)
  }

  private async startMessage(id: string, text: string, sender: TurnSender): Promise<Worker> {
    const message = text.trim()
    if (!message) throw new Error('message is empty')
    const existing = this.store.mustGet(id)
    if (!isEngine(existing.engine)) throw new Error(`engine "${String(existing.engine)}" is no longer supported`)
    if (existing.repo && (await this.options.worktrees.mergedRevision(existing.repo))) {
      throw new Error(`worker ${id} has been merged; start a new worker for follow-up changes`)
    }
    const number = this.store.startTurn(id, message, sender)
    this.runInBackground(this.store.mustGet(id), { workerId: id, number }, message)
    return this.store.mustGet(id)
  }

  async stop(id: string): Promise<Worker> {
    const stopped = this.store.stopRunningTurn(id)
    if (stopped) {
      this.announce(stopped)
      await this.sessions
        .get(id)
        ?.cancel()
        .catch(() => undefined)
    }
    return this.store.mustGet(id)
  }

  async result(id: string, options: { diff?: boolean; fullDiff?: boolean } = {}): Promise<WorkerResult> {
    const { worker, turns } = this.detail(id)
    const repo = hasWorktreeFailure(turns) ? null : worker.repo
    const facts = repo ? await this.options.worktrees.workerFacts({ cwd: worker.cwd, repo }) : null
    const diff =
      repo && options.diff ? await this.options.worktrees.workerDiff({ cwd: worker.cwd, repo }, { full: options.fullDiff }) : null
    return { worker, turns, facts, diff }
  }

  detail(id: string): WorkerDetail {
    return { worker: this.store.mustGet(id), turns: this.store.turns(id) }
  }

  async changes(id: string): Promise<WorkerChanges> {
    const { worker, turns } = this.detail(id)
    const diff =
      worker.repo && !hasWorktreeFailure(turns) ? await this.options.worktrees.workerDiff({ cwd: worker.cwd, repo: worker.repo }) : null
    return { diff, fetchedAt: now() }
  }

  async activity(id: string): Promise<WorkerActivity> {
    const worker = this.store.mustGet(id)
    const activeSession = this.sessions.get(id)
    const [step, changedFiles] = await Promise.all([
      worker.status === 'in_progress'
        ? (
            activeSession?.latestStep?.() ??
            (isEngine(worker.engine) ? this.options.adapters.forEngine(worker.engine).latestStep?.(sessionName(id), worker.cwd) : null) ??
            Promise.resolve(null)
          ).catch(() => null)
        : null,
      worker.repo
        ? this.options.worktrees.workerFacts({ cwd: worker.cwd, repo: worker.repo }).then(
            facts => facts.changedFiles,
            () => [],
          )
        : [],
    ])
    return { step, changedFiles, checkedAt: now() }
  }

  list(): Worker[] {
    return this.store.list()
  }

  listForTask(taskId: string): Worker[] {
    return this.store.listForTask(taskId)
  }

  listForTasks(taskIds: readonly string[]): Worker[] {
    return this.store.listForTasks(taskIds)
  }

  countStandalone(): number {
    return this.store.countStandalone()
  }

  listStandalonePage(options?: { limit?: number; before?: string }): WorkerPage {
    return this.store.listStandalonePage(options)
  }

  get(id: string): Worker {
    return this.store.mustGet(id)
  }

  async reconcile(): Promise<Reconciliation> {
    const interruptedTurns = this.store.interruptRunningTurns('Moxy restarted during this turn')
    for (const turn of interruptedTurns) this.announce(turn)
    const interruptedWorkers = new Set(interruptedTurns.map(turn => turn.workerId))
    const leftover = await this.options.adapters.reconcileSessions(SESSION_PREFIX)
    return { interruptedTurns, orphanedSessions: leftover.filter(name => !interruptedWorkers.has(name.slice(SESSION_PREFIX.length))) }
  }

  interruptAll(): TurnRef[] {
    const interrupted = this.store.interruptRunningTurns('Moxy stopped during this turn')
    for (const session of this.sessions.values()) void session.cancel().catch(() => undefined)
    return interrupted
  }

  async settled(id: string): Promise<void> {
    await this.inFlight.get(id)
  }

  async idle(): Promise<void> {
    await Promise.all(this.inFlight.values())
  }

  private runInBackground(worker: Worker, turn: TurnRef, input: string): void {
    const work = this.runTurn(worker, turn, input)
      .catch((error: unknown) => this.options.log(`worker ${worker.id} turn ${turn.number} could not be recorded: ${errorText(error)}`))
      .finally(() => {
        if (this.inFlight.get(worker.id) === work) this.inFlight.delete(worker.id)
      })
    this.inFlight.set(worker.id, work)
  }

  private async runTurn(worker: Worker, turn: TurnRef, input: string): Promise<void> {
    const adapter = this.options.adapters.forEngine(worker.engine)
    const sessionOptions: SessionOptions = {
      engine: worker.engine,
      cwd: worker.cwd,
      model: worker.model,
      effort: worker.effort,
      sessionKey: sessionName(worker.id),
      timeoutMs: this.options.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS,
      ...WORKER_SESSION_OPTIONS,
      ...(this.options.mcp ? { mcp: this.options.mcp() } : {}),
    }
    let session: AdapterSession | null = null
    let ending: TurnEnding
    let redirected = false
    let collect: Awaited<ReturnType<typeof trackDelivery>> | undefined
    try {
      if (this.store.turnStatus(turn) !== 'in_progress') throw new Error('stopped before the turn began')
      if (worker.repo) collect = await trackDelivery(this.options.worktrees, { cwd: worker.cwd, repo: worker.repo })
      session = worker.nativeSessionId
        ? await adapter.loadSession(worker.nativeSessionId, sessionOptions)
        : await adapter.newSession(sessionOptions)
      this.sessions.set(worker.id, session)
      if (this.store.turnStatus(turn) !== 'in_progress') throw new Error('stopped before the turn began')
      const reply = await session.prompt(workspacePrompt(worker, input, turn.number === 1))
      redirected = this.redirector.consume(turn) && reply.stopReason === 'cancelled'
      ending = await endingFromReply({ ...this.replyContext(worker, turn, session), reply })
    } catch (error) {
      ending = { status: 'failed', output: null, error: errorText(error) }
    } finally {
      this.redirector.consume(turn)
      if (this.sessions.get(worker.id) === session) this.sessions.delete(worker.id)
      await session?.close().catch(() => undefined)
    }
    ending = withEnder(ending, redirected)
    if (collect) await collect(ending)
    const ended = this.store.endTurn(turn, ending)
    if (ended.status === 'failed' || ended.status === 'completed') this.announce(turn)
  }

  private replyContext(worker: Worker, turn: TurnRef, session: AdapterSession) {
    return { worker, turn, session, startedAt: this.store.turn(turn).startedAt, usage: this.options.usage }
  }

  private announce(turn: TurnRef): void {
    this.options.onTurnEnded?.(this.store.mustGet(turn.workerId), this.store.turn(turn))
  }
}

function hasWorktreeFailure(turns: Turn[]): boolean {
  return Boolean(turns[0]?.error?.startsWith(WORKTREE_SETUP_ERROR) || turns.at(-1)?.error?.startsWith(WORKTREE_IDENTITY_ERROR))
}

export function sessionName(workerId: string): string {
  return `${SESSION_PREFIX}${workerId}`
}
