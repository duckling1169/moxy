import { randomBytes } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

import type { Turn, TurnSender, Worker, WorkerActivity, WorkerChanges, WorkerDetail, WorkerPage, WorktreeDiff } from '../contracts/api.js'
import { isEngine } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import { MOXY_MCP_TOOLS } from '../contracts/mcp.js'
import type { AdapterSession, EngineAdapters, SessionOptions } from '../engines/adapters/adapter.js'
import { engineUnavailable } from '../engines/specs.js'
import { protectedFolderOf } from '../repos/folders.js'
import type { WorktreeFacts, Worktrees } from '../repos/worktrees.js'
import { now } from '../shared/clock.js'
import { errorText } from '../shared/errors.js'
import type { Log } from '../shared/log.js'
import type { TurnEnding, TurnRef, WorkerStore } from './store.js'

export type StartWorkerInput = {
  taskId?: string
  folder: string
  engine: Engine
  prompt: string
  title?: string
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
  onTurnEnded?: (worker: Worker, turn: Turn) => void
}

const SESSION_PREFIX = 'moxy-w-'
const DEFAULT_TURN_TIMEOUT_MS = 3 * 24 * 60 * 60_000
const TITLE_MAX_LENGTH = 80
const WORKTREE_SETUP_ERROR = 'could not create the worktree: '

const WORKER_PROMPT = [
  "Hi, I'm Moxy, the orchestrator. I've handed you this piece of work, and you're running in your own git worktree, " +
    'so commit to your branch as you go. Nobody is watching live and nobody can answer questions mid-turn, so make ' +
    'sensible calls yourself and note them at the end.',
  'Your turn ends when you reply, and anything still running stops with it. So do the work yourself, or wait for any ' +
    'subagents to finish before you reply. Run commands in the foreground and wait, even slow ones. If your tool ' +
    "pushes one to the background, keep checking until it's done. Several shorter commands beat one huge one.",
  'Commands get checked before they run, and nobody can approve a prompt. Keep each one plain and literal: one step ' +
    'per command, no shell variables, loops or $(...). If one gets denied for needing approval, retry the same steps ' +
    'as plain commands before you call it blocked.',
  "When you're done, reply with a short summary of what you changed, what you checked and how it went, and anything " +
    "you skipped or weren't sure about.",
].join('\n\n')

export const WORKER_SESSION_OPTIONS = { disallowedTools: [MOXY_MCP_TOOLS], systemPrompt: WORKER_PROMPT }

export class Workers {
  private readonly inFlight = new Map<string, Promise<void>>()
  private readonly sessions = new Map<string, AdapterSession>()
  private readonly busyWorkers = new Set<string>()

  constructor(private readonly options: WorkersOptions) {}

  private get store(): WorkerStore {
    return this.options.store
  }

  async start(input: StartWorkerInput): Promise<Worker> {
    const prompt = input.prompt.trim()
    if (!prompt) throw new Error('a prompt is required')
    if (!this.options.isInstalled(input.engine)) throw new Error(engineUnavailable(input.engine))
    const folder = await this.workableFolder(input.folder)
    const id = randomBytes(4).toString('hex')
    const title = input.title?.trim() || titleFrom(prompt)
    const repo = await this.options.worktrees.repoOf(folder)
    const planned = repo ? await this.options.worktrees.plan(repo, { engine: input.engine, title, id }) : null

    const worker = this.store.create(
      {
        id,
        taskId: input.taskId ?? null,
        title,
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
    if (this.inFlight.has(id)) throw new Error(`worker ${id} is still finishing its last turn`)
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

  private async workableFolder(asked: string): Promise<string> {
    const folder = await realpath(resolve(asked)).catch(() => {
      throw new Error(`folder not found: ${asked}`)
    })
    if (!(await stat(folder)).isDirectory()) throw new Error(`not a folder: ${asked}`)
    const guarded = protectedFolderOf(folder, this.options.protectedFolders)
    if (guarded) throw new Error(`refusing to run a worker in ${folder}: it is inside protected folder ${guarded}`)
    return folder
  }

  private runInBackground(worker: Worker, turn: TurnRef, input: string): void {
    const work = this.runTurn(worker, turn, input)
      .catch((error: unknown) => this.options.log(`worker ${worker.id} turn ${turn.number} could not be recorded: ${errorText(error)}`))
      .finally(() => this.inFlight.delete(worker.id))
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
    }
    let session: AdapterSession | null = null
    let ending: TurnEnding
    try {
      if (this.store.turnStatus(turn) !== 'in_progress') throw new Error('stopped before the turn began')
      session = worker.nativeSessionId
        ? await adapter.loadSession(worker.nativeSessionId, sessionOptions)
        : await adapter.newSession(sessionOptions)
      this.sessions.set(worker.id, session)
      if (this.store.turnStatus(turn) !== 'in_progress') throw new Error('stopped before the turn began')
      const reply = await session.prompt(input)
      ending = {
        status: reply.error ? 'failed' : 'completed',
        output: reply.output,
        error: reply.error,
        diagnostics: reply.diagnostics ?? {
          stopReason: reply.stopReason === 'end_turn' && reply.error ? null : reply.stopReason,
          toolStepCount: 0,
          toolSteps: [],
          warnings: [],
        },
        nativeSessionId: reply.nativeSessionId,
      }
    } catch (error) {
      ending = { status: 'failed', output: null, error: errorText(error) }
    } finally {
      this.sessions.delete(worker.id)
      await session?.close().catch(() => undefined)
    }
    const ended = this.store.endTurn(turn, ending)
    if (ended.status === 'failed' || ended.status === 'completed') this.announce(turn)
  }

  private announce(turn: TurnRef): void {
    this.options.onTurnEnded?.(this.store.mustGet(turn.workerId), this.store.turn(turn))
  }
}

function hasWorktreeFailure(turns: Turn[]): boolean {
  return turns[0]?.status === 'failed' && (turns[0].error?.startsWith(WORKTREE_SETUP_ERROR) ?? false)
}

export function sessionName(workerId: string): string {
  return `${SESSION_PREFIX}${workerId}`
}

function titleFrom(prompt: string): string {
  const firstLine = (prompt.split(/\r?\n/).find(line => line.trim()) ?? prompt).replace(/^#+\s*/, '').trim()
  return firstLine.length > TITLE_MAX_LENGTH ? `${firstLine.slice(0, TITLE_MAX_LENGTH - 1)}…` : firstLine
}
