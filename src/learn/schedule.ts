import type { ModelChoice } from '../contracts/api.js'
import type {
  LearnObjective,
  LearnObjectiveEvent,
  LearnObjectiveState,
  LearnScope,
  LearnSession,
  LearnTurn,
  LearnTurnEnding,
  StartLearnTurn,
  UpdateObjectiveInput,
} from '../contracts/learn.js'
import type { Database } from '../db/database.js'
import { textOrNull } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import { checkObjectiveUpdate, toLearnTurn, toObjective, toObjectiveEvent, toSession } from './scoring.js'

export const RETENTION_DAYS = [3, 7, 14, 30] as const
const DAY_MS = 24 * 60 * 60 * 1000

export type ReviewScheduleState = {
  reviewStreak: number
  lastReviewedAt: string | null
  nextReviewAt: string | null
}

export type ReviewScheduleInput = ReviewScheduleState & {
  previousState: LearnObjectiveState
  state: LearnObjectiveState
  now: string
}

export function isTopicDue(nextReviewAt: string | null, nowIso: string): boolean {
  if (!nextReviewAt) return false
  return Date.parse(nextReviewAt) <= Date.parse(nowIso)
}

export function scheduleObjectiveReview(input: ReviewScheduleInput): ReviewScheduleState {
  if (input.state < input.previousState) {
    return {
      reviewStreak: 0,
      lastReviewedAt: input.now,
      nextReviewAt: addDays(input.now, 1),
    }
  }
  if (input.state === 2 && input.previousState < 2) {
    return {
      reviewStreak: input.reviewStreak,
      lastReviewedAt: input.now,
      nextReviewAt: addDays(input.now, 1),
    }
  }
  if (input.state === 3) {
    const advancesStreak =
      input.reviewStreak === 0 ||
      isTopicDue(input.nextReviewAt, input.now) ||
      (input.lastReviewedAt !== null && Date.parse(input.now) - Date.parse(input.lastReviewedAt) >= DAY_MS)
    const reviewStreak = advancesStreak ? input.reviewStreak + 1 : input.reviewStreak
    const index = Math.min(Math.max(reviewStreak - 1, 0), RETENTION_DAYS.length - 1)
    const days = RETENTION_DAYS[index] ?? 3
    return {
      reviewStreak,
      lastReviewedAt: input.now,
      nextReviewAt: addDays(input.now, days),
    }
  }
  return {
    reviewStreak: input.reviewStreak,
    lastReviewedAt: input.lastReviewedAt,
    nextReviewAt: input.nextReviewAt,
  }
}

export function applyObjectiveUpdate(
  database: Database,
  input: UpdateObjectiveInput,
  context: { current: LearnObjective; topicRow: Row; userMessage: string; isLeaf: boolean; now: string },
): { objective: LearnObjective; event: LearnObjectiveEvent } {
  const turnId = input.turnId ?? null
  const turnCheckSql = 'SELECT 1 FROM learn_objective_events WHERE objective_id = ? AND turn_id = ? AND state > previous_state'
  const alreadyUpdatedInTurn = turnId !== null && Boolean(database.prepare(turnCheckSql).get(context.current.id, turnId))
  const verdict = checkObjectiveUpdate({
    previousState: context.current.state,
    nextState: input.state,
    quote: input.quote,
    rationale: input.rationale,
    userMessage: context.userMessage,
    unaidedAt: context.current.unaidedAt,
    now: context.now,
    placement: input.placement ?? false,
    alreadyUpdatedInTurn,
    isLeaf: context.isLeaf,
  })
  if (!verdict.ok) throw new Error(verdict.error)
  const quote = input.quote.trim()
  const rationale = input.rationale.trim()
  database
    .prepare('UPDATE learn_objectives SET state = ?, unaided_at = ?, evidence_quote = ?, rationale = ?, updated_at = ? WHERE id = ?')
    .run(input.state, verdict.unaidedAt, quote || null, rationale, context.now, context.current.id)
  const eventRow = database
    .prepare(
      'INSERT INTO learn_objective_events (objective_id, topic_id, turn_id, previous_state, state, quote, rationale, placement, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
    )
    .get(
      context.current.id,
      context.current.topicId,
      turnId,
      context.current.state,
      input.state,
      quote,
      rationale,
      Number(Boolean(input.placement)),
      context.now,
    ) as Row
  const schedule = scheduleObjectiveReview({
    reviewStreak: Number(context.topicRow.review_streak),
    lastReviewedAt: textOrNull(context.topicRow, 'last_reviewed_at'),
    nextReviewAt: textOrNull(context.topicRow, 'next_review_at'),
    previousState: context.current.state,
    state: input.state,
    now: context.now,
  })
  database
    .prepare('UPDATE learn_topics SET review_streak = ?, last_reviewed_at = ?, next_review_at = ?, updated_at = ? WHERE id = ?')
    .run(schedule.reviewStreak, schedule.lastReviewedAt, schedule.nextReviewAt, context.now, context.current.topicId)
  const updatedObj = database.prepare('SELECT * FROM learn_objectives WHERE id = ?').get(context.current.id) as Row
  return { objective: toObjective(updatedObj), event: toObjectiveEvent(eventRow) }
}

export function upsertLearnSession(
  database: Database,
  scope: LearnScope,
  state: ModelChoice & { nativeSessionId: string | null; sessionTurns: number; now: string },
): LearnSession {
  const row = database
    .prepare(
      'INSERT INTO learn_sessions (scope, engine, model, effort, native_session_id, session_turns, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (scope) DO UPDATE SET engine = excluded.engine, model = excluded.model, effort = excluded.effort, native_session_id = excluded.native_session_id, session_turns = excluded.session_turns, updated_at = excluded.updated_at RETURNING *',
    )
    .get(scope, state.engine, state.model, state.effort, state.nativeSessionId, state.sessionTurns, state.now) as Row
  return toSession(row)
}

export function insertLearnTurn(database: Database, input: StartLearnTurn, nowIso: string): { turn: LearnTurn; created: boolean } {
  const existing = database.prepare('SELECT * FROM learn_turns WHERE source = ?').get(input.source) as Row | undefined
  if (existing) return { turn: toLearnTurn(existing), created: false }
  if (database.prepare(`SELECT 1 FROM learn_turns WHERE topic_id IS ? AND status = 'in_progress'`).get(input.topicId)) {
    throw new Error('A turn is already in progress for this chat; wait for it or stop it first.')
  }
  const attachmentsJson = input.attachments?.length ? JSON.stringify(input.attachments) : null
  const insertSql = `INSERT INTO learn_turns (topic_id, source, input, attachments_json, engine, model, effort, status, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'in_progress', ?) RETURNING *`
  const inserted = database
    .prepare(insertSql)
    .get(input.topicId, input.source, input.input, attachmentsJson, input.engine, input.model, input.effort, nowIso) as Row
  return { turn: toLearnTurn(inserted), created: true }
}

export function finishLearnTurn(
  database: Database,
  current: LearnTurn,
  context: { scope: LearnScope; ending: LearnTurnEnding; now: string },
): void {
  const { scope, ending, now } = context
  const endSql = `UPDATE learn_turns SET status = ?, output = ?, error = ?, recovery = ?, ended_at = ? WHERE id = ? AND status = 'in_progress'`
  const updated = database
    .prepare(endSql)
    .run(ending.status, ending.output, ending.error, ending.recovery ? JSON.stringify(ending.recovery) : null, now, current.id)
  if (Number(updated.changes) === 0) return
  if (ending.status === 'completed' && ending.nativeSessionId) {
    const prev = database.prepare('SELECT session_turns FROM learn_sessions WHERE scope = ?').get(scope) as Row | undefined
    upsertLearnSession(database, scope, {
      engine: current.engine,
      model: current.model,
      effort: current.effort,
      nativeSessionId: ending.nativeSessionId,
      sessionTurns: Number(prev?.session_turns ?? 0) + 1,
      now,
    })
  } else {
    database
      .prepare('UPDATE learn_sessions SET native_session_id = NULL, session_turns = 0, updated_at = ? WHERE scope = ?')
      .run(now, scope)
  }
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString()
}
