import type { ConversationPage, Message, ModelChoice, OrchestratorTurn, Recovery } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import type { Engine } from '../contracts/engines.js'
import type { MessageReferences } from '../contracts/mentions.js'
import { ORCHESTRATOR_ENGINES } from '../contracts/engines.js'
import type { Database } from '../db/database.js'
import { numberOrNull, textOrNull } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'
import { parseSuggest } from './suggest.js'
import type { WorkerTurnEnded } from './worker-events.js'
import { preferenceEvents, queryConversationPage, toOrchestratorTurn as toTurn } from './conversation-page.js'
import { recordFullRotation, recordReset, resumeFallback, sessionFull, turnEpoch, validTokens } from './rotation-events.js'

export type OrchestratorState = ModelChoice & {
  nativeSessionId: string | null
  sessionEpoch: number
  sessionTurns: number
  contextUsed: number | null
  contextLimit: number | null
  baselineTokens: number | null
  contextTokens: number | null
}
export type SessionPolicy = Partial<typeof DEFAULT_SESSION_POLICY>

const DEFAULT_SESSION_POLICY = { maxTurns: 20 }

export type InboxItem =
  | { kind: 'user_message'; source: string; body: { text: string; attachments?: MessageAttachment[] } & Partial<MessageReferences> }
  | { kind: 'worker_turn_ended'; source: string; body: WorkerTurnEnded }
  | { kind: 'follow_up'; source: string; body: { id: string; prompt: string; dueAt: string } }

export type ReceivedItem = InboxItem & { id: number; receivedAt: string; orchestratorTurnId: number | null; interruptedDeliveries: number }

export type OrchestratorTurnEnding = {
  progress?: string[]
  status: 'completed' | 'failed'
  output: string | null
  error: string | null
  nativeSessionId: string | null
  recovery?: Recovery | null
  context?: { used: number; limit: number }
  measured?: { first: number | null; last: number | null }
}

export function userMessage(
  text: string,
  id: string,
  extras: { attachments?: MessageAttachment[]; references?: MessageReferences } = {},
): InboxItem {
  const { attachments = [], references } = extras
  return {
    kind: 'user_message',
    source: `user:${id}`,
    body: {
      text,
      ...(attachments.length && { attachments }),
      ...(references?.skills.length && { skills: references.skills }),
      ...(references?.mentions.length && { mentions: references.mentions }),
    },
  }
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

  mentionedRepos(): string[] {
    const rows = this.database.prepare(`SELECT body FROM inbox WHERE kind = 'user_message' AND body LIKE '%"kind":"repo"%'`).all() as Row[]
    const bodies = rows.map(row => JSON.parse(String(row.body)) as { mentions?: MessageReferences['mentions'] })
    return bodies.flatMap(body => (body.mentions ?? []).filter(mention => mention.kind === 'repo').map(mention => mention.id))
  }

  orchestrator(): OrchestratorState {
    const row = this.database.prepare('SELECT * FROM orchestrator WHERE id = 1').get() as Row
    return {
      engine: String(row.engine) as Engine,
      model: textOrNull(row, 'model'),
      effort: textOrNull(row, 'effort'),
      nativeSessionId: textOrNull(row, 'native_session_id'),
      sessionEpoch: Number(row.session_epoch),
      sessionTurns: Number(row.session_turns),
      contextUsed: numberOrNull(row, 'context_used'),
      contextLimit: numberOrNull(row, 'context_limit'),
      baselineTokens: numberOrNull(row, 'baseline_tokens'),
      contextTokens: numberOrNull(row, 'context_tokens'),
    }
  }

  beginTurn(): { turn: OrchestratorTurn; items: ReceivedItem[]; nativeSessionId: string | null } | null {
    return this.database.transaction(() => {
      if (this.database.prepare(`SELECT 1 FROM orchestrator_turns WHERE status = 'in_progress'`).get()) return null
      const pending = this.pendingItems()
      if (pending.length === 0) return null
      let state = this.orchestrator()
      if (state.nativeSessionId && sessionFull(state, { ...DEFAULT_SESSION_POLICY, ...this.policy }.maxTurns)) {
        recordFullRotation(this.database, state)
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

  appendOutput(turnId: number, text: string): void {
    this.database
      .prepare("UPDATE orchestrator_turns SET output = COALESCE(output, '') || ? WHERE id = ? AND status = 'in_progress'")
      .run(text, turnId)
  }

  endTurn(turnId: number, ending: OrchestratorTurnEnding): OrchestratorTurn {
    const suggested = parseSuggest(ending.output)
    this.database.transaction(() => {
      const ended = this.database
        .prepare(
          `UPDATE orchestrator_turns SET status = ?, output = COALESCE(?, output), progress_json = ?, suggestion = ?, error = ?, recovery = ?, ended_at = ? WHERE id = ? AND status = 'in_progress'`,
        )
        .run(
          ending.status,
          suggested.output,
          JSON.stringify(ending.progress ?? []),
          suggested.suggestion,
          ending.error,
          ending.recovery ? JSON.stringify(ending.recovery) : null,
          now(),
          turnId,
        )
      if (ended.changes > 0 && this.turnEpoch(turnId) === this.orchestrator().sessionEpoch) {
        if (ending.status === 'completed' && ending.nativeSessionId) {
          this.database
            .prepare(
              `UPDATE orchestrator SET native_session_id = ?, baseline_tokens = CASE WHEN session_turns = 0 THEN ? ELSE baseline_tokens END, context_tokens = ?, session_turns = session_turns + 1, context_used = ?, context_limit = ? WHERE id = 1`,
            )
            .run(
              ending.nativeSessionId,
              validTokens(ending.measured?.first),
              validTokens(ending.measured?.last),
              ending.context?.used ?? null,
              ending.context?.limit ?? null,
            )
        } else this.resetNative('failure')
      }
    })
    return this.mustGetTurn(turnId)
  }

  configure(choice: ModelChoice): OrchestratorState {
    this.assertOrchestrates(choice)
    const current = this.orchestrator()
    if (current.engine !== choice.engine || current.model !== choice.model || current.effort !== choice.effort) {
      this.switchTo(choice, 'configuration')
    }
    return this.orchestrator()
  }

  turnEpoch(turnId: number): number | null {
    return turnEpoch(this.database, turnId)
  }

  resumeFallback(turnId: number): void {
    this.database.transaction(() => resumeFallback(this.database, this.orchestrator(), turnId))
  }

  failOver(turnId: number, choice: ModelChoice, note: string): OrchestratorTurn | null {
    return this.database.transaction(() => {
      const ended = this.database
        .prepare(
          `UPDATE orchestrator_turns SET status = 'cancelled', output = ?, error = NULL, ended_at = ? WHERE id = ? AND status = 'in_progress'`,
        )
        .run(note, now(), turnId)
      if (!ended.changes) return null
      this.assertOrchestrates(choice)
      this.switchTo(choice, 'failover')
      this.database.prepare('UPDATE inbox SET orchestrator_turn_id = NULL WHERE orchestrator_turn_id = ?').run(turnId)
      return this.mustGetTurn(turnId)
    })
  }

  stopRunningTurn(reason: string): OrchestratorTurn | null {
    const row = this.database
      .prepare(`UPDATE orchestrator_turns SET status = 'cancelled', error = ?, ended_at = ? WHERE status = 'in_progress' RETURNING id`)
      .get(reason, now()) as Row | undefined
    if (!row) return null
    this.resetNative('cancellation')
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

  attachImage(turnId: number, file: MessageAttachment): void {
    const result = this.database
      .prepare(
        "UPDATE orchestrator_turns SET attachments_json = json_insert(attachments_json, '$[#]', json(?)) WHERE id = ? AND status = 'in_progress'",
      )
      .run(JSON.stringify(file), turnId)
    if (!result.changes) throw new Error('The orchestrator turn has ended')
  }

  runningTurn(): OrchestratorTurn | null {
    const row = this.database.prepare(`SELECT * FROM orchestrator_turns WHERE status = 'in_progress'`).get() as Row | undefined
    return row ? toTurn(row) : null
  }

  interruptRunningTurn(reason: string, resetReason: 'restart' | 'cancellation' = 'cancellation'): OrchestratorTurn | null {
    return this.database.transaction(() => {
      const row = this.database
        .prepare(`UPDATE orchestrator_turns SET status = 'cancelled', error = ?, ended_at = ? WHERE status = 'in_progress' RETURNING id`)
        .get(reason, now()) as Row | undefined
      if (!row) return null
      const turnId = Number(row.id)
      this.resetNative(resetReason)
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
          skills: item.kind === 'user_message' ? item.body.skills : undefined,
          mentions: item.kind === 'user_message' ? item.body.mentions : undefined,
          at: item.receivedAt,
          orchestratorTurnId: item.orchestratorTurnId,
        },
      ]),
      ...turns.map((turn): [string, Message] => [turn.endedAt ?? turn.startedAt, { role: 'orchestrator', turn }]),
      ...preferenceEvents(this.database).map((event): [string, Message] => [event.at, event]),
    ]
    return timed.sort(([a], [b]) => a.localeCompare(b)).map(([, entry]) => entry)
  }

  conversationPage(options?: { limit?: number; before?: string }): ConversationPage {
    return queryConversationPage(this.database, options)
  }

  private pendingItems(): ReceivedItem[] {
    const rows = this.database.prepare('SELECT * FROM inbox WHERE orchestrator_turn_id IS NULL ORDER BY id').all() as Row[]
    return rows.map(toItem)
  }

  private assertOrchestrates(choice: ModelChoice): void {
    if (!(ORCHESTRATOR_ENGINES as readonly Engine[]).includes(choice.engine)) throw new Error(`${choice.engine} cannot orchestrate Moxy`)
  }

  private switchTo(choice: ModelChoice, reason: string): void {
    this.resetNative(reason)
    this.database
      .prepare('UPDATE orchestrator SET engine = ?, model = ?, effort = ? WHERE id = 1')
      .run(choice.engine, choice.model, choice.effort)
  }

  private resetNative(reason?: string): void {
    const state = this.orchestrator()
    if (reason && state.nativeSessionId) recordReset(this.database, state, reason)
    this.database
      .prepare(
        'UPDATE orchestrator SET native_session_id = NULL, session_epoch = session_epoch + 1, session_turns = 0, context_used = NULL, context_limit = NULL, baseline_tokens = NULL, context_tokens = NULL WHERE id = 1',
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
