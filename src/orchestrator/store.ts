import type { Message, ModelChoice, OrchestratorTurn, Recovery, Turn, Worker } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import type { Engine } from '../contracts/engines.js'
import { ORCHESTRATOR_ENGINES } from '../contracts/engines.js'
import type { Database } from '../db/database.js'
import { numberOrNull, textOrNull, turnFields } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'

export type OrchestratorState = ModelChoice & {
  nativeSessionId: string | null
  sessionEpoch: number
  sessionChars: number
  sessionTurns: number
  contextUsed: number | null
  contextLimit: number | null
}
export type SessionPolicy = Partial<typeof DEFAULT_SESSION_POLICY>

const DEFAULT_SESSION_POLICY = { maxChars: 128000, maxTurns: 20, contextRatio: 0.8 }

export type WorkerTurnEnded = {
  workerId: string
  taskId: string | null
  title: string
  turn: number
  status: string
  output: string | null
  error: string | null
}

export type InboxItem =
  | { kind: 'user_message'; source: string; body: { text: string; attachments?: MessageAttachment[] } }
  | { kind: 'worker_turn_ended'; source: string; body: WorkerTurnEnded }
  | { kind: 'follow_up'; source: string; body: { id: string; prompt: string; dueAt: string } }

export type ReceivedItem = InboxItem & { id: number; receivedAt: string; orchestratorTurnId: number | null; interruptedDeliveries: number }

export type OrchestratorTurnEnding = {
  status: 'completed' | 'failed'
  output: string | null
  error: string | null
  nativeSessionId: string | null
  recovery?: Recovery | null
  context?: { used: number; limit: number }
  inputChars?: number
  toolChars?: number
}

export function workerTurnEnded(worker: Worker, turn: Turn): InboxItem {
  return {
    kind: 'worker_turn_ended',
    source: `worker:${worker.id}:${turn.number}`,
    body: {
      workerId: worker.id,
      taskId: worker.taskId,
      title: worker.title,
      turn: turn.number,
      status: turn.status,
      output: turn.output,
      error: turn.error,
    },
  }
}

export function userMessage(text: string, id: string, attachments: MessageAttachment[] = []): InboxItem {
  return { kind: 'user_message', source: `user:${id}`, body: attachments.length ? { text, attachments } : { text } }
}

export class ConversationStore {
  constructor(
    private readonly database: Database,
    private readonly policy: SessionPolicy = {},
  ) {}

  receive(item: InboxItem): boolean {
    const inserted = this.database
      .prepare('INSERT INTO inbox (source, kind, body, received_at) VALUES (?, ?, ?, ?) ON CONFLICT (source) DO NOTHING')
      .run(item.source, item.kind, JSON.stringify(item.body), now())
    return inserted.changes > 0
  }

  orchestrator(): OrchestratorState {
    const row = this.database.prepare('SELECT * FROM orchestrator WHERE id = 1').get() as Row
    return {
      engine: String(row.engine) as Engine,
      model: textOrNull(row, 'model'),
      effort: textOrNull(row, 'effort'),
      nativeSessionId: textOrNull(row, 'native_session_id'),
      sessionEpoch: Number(row.session_epoch),
      sessionChars: Number(row.session_chars),
      sessionTurns: Number(row.session_turns),
      contextUsed: numberOrNull(row, 'context_used'),
      contextLimit: numberOrNull(row, 'context_limit'),
    }
  }

  beginTurn(): { turn: OrchestratorTurn; items: ReceivedItem[]; nativeSessionId: string | null } | null {
    return this.database.transaction(() => {
      if (this.database.prepare(`SELECT 1 FROM orchestrator_turns WHERE status = 'in_progress'`).get()) return null
      const pending = this.pendingItems()
      if (pending.length === 0) return null
      let state = this.orchestrator()
      if (state.nativeSessionId && this.sessionFull(state)) {
        this.resetNative()
        state = this.orchestrator()
      }
      const inserted = this.database
        .prepare(
          `INSERT INTO orchestrator_turns (engine, model, effort, status, started_at, session_epoch) VALUES (?, ?, ?, 'in_progress', ?, ?) RETURNING id`,
        )
        .get(state.engine, state.model, state.effort, now(), state.sessionEpoch) as Row
      const turnId = Number(inserted.id)
      this.database.prepare('UPDATE inbox SET orchestrator_turn_id = ? WHERE orchestrator_turn_id IS NULL').run(turnId)
      return {
        turn: this.mustGetTurn(turnId),
        items: pending.map(item => ({ ...item, orchestratorTurnId: turnId })),
        nativeSessionId: state.nativeSessionId,
      }
    })
  }

  endTurn(turnId: number, ending: OrchestratorTurnEnding): OrchestratorTurn {
    this.database.transaction(() => {
      const ended = this.database
        .prepare(
          `UPDATE orchestrator_turns SET status = ?, output = ?, error = ?, recovery = ?, ended_at = ? WHERE id = ? AND status = 'in_progress'`,
        )
        .run(ending.status, ending.output, ending.error, ending.recovery ? JSON.stringify(ending.recovery) : null, now(), turnId)
      const turn = this.database.prepare('SELECT session_epoch FROM orchestrator_turns WHERE id = ?').get(turnId) as Row | undefined
      if (ended.changes > 0 && Number(turn?.session_epoch) === this.orchestrator().sessionEpoch) {
        if (ending.status === 'completed' && ending.nativeSessionId) {
          this.database
            .prepare(
              `UPDATE orchestrator SET native_session_id = ?, session_chars = session_chars + ?, session_turns = session_turns + 1, context_used = ?, context_limit = ? WHERE id = 1`,
            )
            .run(
              ending.nativeSessionId,
              (ending.inputChars ?? 0) + (ending.output?.length ?? 0) + (ending.toolChars ?? 0),
              ending.context?.used ?? null,
              ending.context?.limit ?? null,
            )
        } else this.resetNative()
      }
    })
    return this.mustGetTurn(turnId)
  }

  recordToolTraffic(turnId: number, chars: number): void {
    if (!Number.isFinite(chars) || chars <= 0) return
    this.database
      .prepare(
        `UPDATE orchestrator SET session_chars = session_chars + ? WHERE id = 1 AND EXISTS (
      SELECT 1 FROM orchestrator_turns WHERE id = ? AND status = 'in_progress' AND session_epoch = orchestrator.session_epoch
    )`,
      )
      .run(chars, turnId)
  }

  configure(choice: ModelChoice): OrchestratorState {
    if (!(ORCHESTRATOR_ENGINES as readonly Engine[]).includes(choice.engine)) throw new Error(`${choice.engine} cannot orchestrate Moxy`)
    const current = this.orchestrator()
    if (current.engine !== choice.engine || current.model !== choice.model || current.effort !== choice.effort) {
      this.database
        .prepare('UPDATE orchestrator SET engine = ?, model = ?, effort = ? WHERE id = 1')
        .run(choice.engine, choice.model, choice.effort)
      this.resetNative()
    }
    return this.orchestrator()
  }

  stopRunningTurn(reason: string): OrchestratorTurn | null {
    const row = this.database
      .prepare(`UPDATE orchestrator_turns SET status = 'cancelled', error = ?, ended_at = ? WHERE status = 'in_progress' RETURNING id`)
      .get(reason, now()) as Row | undefined
    if (!row) return null
    this.resetNative()
    return this.mustGetTurn(Number(row.id))
  }

  retryTurn(turnId: number, choice?: ModelChoice): OrchestratorTurn {
    return this.database.transaction(() => {
      const turn = this.mustGetTurn(turnId)
      if (turn.status !== 'failed' || turn.retried)
        throw new Error(
          `orchestrator turn ${turnId} is ${turn.retried ? 'already retried' : turn.status}; only a failed turn can be retried`,
        )
      if (choice) this.configure(choice)
      this.database.prepare('UPDATE orchestrator_turns SET retried_at = ? WHERE id = ?').run(now(), turnId)
      this.database.prepare('UPDATE inbox SET orchestrator_turn_id = NULL WHERE orchestrator_turn_id = ?').run(turnId)
      return this.mustGetTurn(turnId)
    })
  }

  runningTurn(): OrchestratorTurn | null {
    const row = this.database.prepare(`SELECT * FROM orchestrator_turns WHERE status = 'in_progress'`).get() as Row | undefined
    return row ? toTurn(row) : null
  }

  interruptRunningTurn(reason: string): OrchestratorTurn | null {
    return this.database.transaction(() => {
      const row = this.database
        .prepare(`UPDATE orchestrator_turns SET status = 'cancelled', error = ?, ended_at = ? WHERE status = 'in_progress' RETURNING id`)
        .get(reason, now()) as Row | undefined
      if (!row) return null
      const turnId = Number(row.id)
      this.resetNative()
      this.database
        .prepare(
          'UPDATE inbox SET orchestrator_turn_id = NULL, interrupted_deliveries = interrupted_deliveries + 1 WHERE orchestrator_turn_id = ?',
        )
        .run(turnId)
      return this.mustGetTurn(turnId)
    })
  }

  conversation(): Message[] {
    const users = (this.database.prepare(`SELECT * FROM inbox WHERE kind = 'user_message' ORDER BY id`).all() as Row[]).map(toItem)
    const turns = (this.database.prepare('SELECT * FROM orchestrator_turns ORDER BY id').all() as Row[]).map(toTurn)
    const timed: [string, Message][] = [
      ...users.map((item): [string, Message] => [
        item.receivedAt,
        {
          role: 'user',
          inboxId: item.id,
          source: item.source,
          text: item.kind === 'user_message' ? item.body.text : '',
          attachments: item.kind === 'user_message' ? item.body.attachments : undefined,
          at: item.receivedAt,
          orchestratorTurnId: item.orchestratorTurnId,
        },
      ]),
      ...turns.map((turn): [string, Message] => [turn.endedAt ?? turn.startedAt, { role: 'orchestrator', turn }]),
    ]
    return timed.sort(([a], [b]) => a.localeCompare(b)).map(([, entry]) => entry)
  }

  private pendingItems(): ReceivedItem[] {
    const rows = this.database.prepare('SELECT * FROM inbox WHERE orchestrator_turn_id IS NULL ORDER BY id').all() as Row[]
    return rows.map(toItem)
  }

  private sessionFull(state: OrchestratorState): boolean {
    const policy = { ...DEFAULT_SESSION_POLICY, ...this.policy }
    const hasContext = state.contextUsed !== null && state.contextLimit !== null && state.contextLimit > 0
    return (
      state.sessionTurns >= policy.maxTurns ||
      (hasContext ? state.contextUsed! / state.contextLimit! >= policy.contextRatio : state.sessionChars >= policy.maxChars)
    )
  }

  private resetNative(): void {
    this.database
      .prepare(
        'UPDATE orchestrator SET native_session_id = NULL, session_epoch = session_epoch + 1, session_chars = 0, session_turns = 0, context_used = NULL, context_limit = NULL WHERE id = 1',
      )
      .run()
  }

  private mustGetTurn(id: number): OrchestratorTurn {
    const row = this.database.prepare('SELECT * FROM orchestrator_turns WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new Error(`unknown orchestrator turn ${id}`)
    return toTurn(row)
  }
}

function toItem(row: Row): ReceivedItem {
  return {
    id: Number(row.id),
    source: String(row.source),
    kind: String(row.kind),
    body: JSON.parse(String(row.body)) as InboxItem['body'],
    receivedAt: String(row.received_at),
    orchestratorTurnId: numberOrNull(row, 'orchestrator_turn_id'),
    interruptedDeliveries: Number(row.interrupted_deliveries),
  } as ReceivedItem
}

function toTurn(row: Row): OrchestratorTurn {
  return {
    ...turnFields(row),
    id: Number(row.id),
    engine: String(row.engine) as Engine,
    retried: row.retried_at !== null,
    recovery: row.recovery === null || row.recovery === undefined ? null : (JSON.parse(String(row.recovery)) as Recovery),
  }
}
