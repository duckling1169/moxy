import type { ModelChoice, Recovery } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import type { Engine } from '../contracts/engines.js'
import type * as Learn from '../contracts/learn.js'
import type { Database } from '../db/database.js'
import { numberOrNull, textOrNull, turnFields } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import { isObjectiveDue, scheduleObjectiveReview, topicReviewSummary } from './schedule.js'
import type { ObjectiveScheduleSnapshot } from './schedule.js'
import { checkObjectiveUpdate, descendantLeafScores, leafScore, parentMetrics, reachesTopic, validateObjectiveDrafts } from './scoring.js'
import { normalizeTopicTitle } from './topic-index.js'

function pushMap<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

export function toObjective(row: Row, nowIso: string): Learn.LearnObjective {
  const state = String(row.state) as Learn.LearnObjectiveState
  const nextReviewAt = textOrNull(row, 'next_review_at')
  return {
    id: Number(row.id),
    topicId: String(row.topic_id),
    position: Number(row.position),
    label: String(row.label),
    passBar: String(row.pass_bar),
    state,
    lastTestedAt: textOrNull(row, 'last_tested_at'),
    nextReviewAt,
    reviewStreak: Number(row.review_streak),
    due: isObjectiveDue({ state, nextReviewAt }, nowIso),
    evidenceQuote: textOrNull(row, 'evidence_quote'),
    rationale: textOrNull(row, 'rationale'),
    updatedAt: String(row.updated_at),
  }
}

export const toObjectiveEvent = (row: Row): Learn.LearnObjectiveEvent => ({
  id: Number(row.id),
  objectiveId: Number(row.objective_id),
  topicId: String(row.topic_id),
  turnId: numberOrNull(row, 'turn_id'),
  previousState: String(row.previous_state) as Learn.LearnObjectiveState,
  state: String(row.state) as Learn.LearnObjectiveState,
  quote: String(row.quote),
  rationale: String(row.rationale),
  quickCheck: Number(row.quick_check) === 1,
  createdAt: String(row.created_at),
})

export const toSession = (row: Row): Learn.LearnSession => ({
  scope: String(row.scope) as Learn.LearnScope,
  engine: String(row.engine) as Engine,
  model: textOrNull(row, 'model'),
  effort: textOrNull(row, 'effort'),
  nativeSessionId: textOrNull(row, 'native_session_id'),
  sessionTurns: Number(row.session_turns),
  updatedAt: String(row.updated_at),
})

export const toLearnTurn = (row: Row): Learn.LearnTurn => ({
  ...turnFields(row),
  id: Number(row.id),
  topicId: textOrNull(row, 'topic_id'),
  source: String(row.source),
  input: String(row.input),
  attachments: row.attachments_json === null ? [] : (JSON.parse(String(row.attachments_json)) as MessageAttachment[]),
  engine: String(row.engine) as Engine,
  retried: row.retried_at !== null,
  recovery: row.recovery === null || row.recovery === undefined ? null : (JSON.parse(String(row.recovery)) as Recovery),
})

export function buildLearnTopics(input: {
  rows: readonly Row[]
  edges: readonly Row[]
  objectives: readonly Row[]
  runningIds: ReadonlySet<string>
  lastChatByTopic: ReadonlyMap<string, string>
  nowIso: string
}): Learn.LearnTopic[] {
  const parentsBySubtopic = new Map<string, string[]>()
  const subtopicsByParent = new Map<string, string[]>()
  const relatedById = new Map<string, string[]>()
  const prerequisitesBySource = new Map<string, string[]>()
  for (const edge of input.edges) {
    const source = String(edge.source_id)
    const target = String(edge.target_id)
    const kind = String(edge.kind) as Learn.LearnEdgeKind
    if (kind === 'subtopic') {
      pushMap(parentsBySubtopic, target, source)
      pushMap(subtopicsByParent, source, target)
    } else if (kind === 'related') {
      pushMap(relatedById, source, target)
      pushMap(relatedById, target, source)
    } else pushMap(prerequisitesBySource, source, target)
  }
  const objectivesByTopic = new Map<string, ObjectiveScheduleSnapshot[]>()
  for (const row of input.objectives) {
    pushMap(objectivesByTopic, String(row.topic_id), {
      state: String(row.state) as Learn.LearnObjectiveState,
      nextReviewAt: textOrNull(row, 'next_review_at'),
    })
  }
  const leafScoreById = new Map<string, number>()
  for (const row of input.rows) {
    const id = String(row.id)
    if ((subtopicsByParent.get(id) ?? []).length === 0) {
      leafScoreById.set(id, leafScore((objectivesByTopic.get(id) ?? []).map(item => item.state)))
    }
  }
  return input.rows.map(row => {
    const id = String(row.id)
    const subtopics = subtopicsByParent.get(id) ?? []
    const isParent = subtopics.length > 0
    const metrics = isParent ? parentMetrics(descendantLeafScores(id, subtopicsByParent, leafScoreById)) : null
    const review = isParent ? { due: false, nextReviewAt: null } : topicReviewSummary(objectivesByTopic.get(id) ?? [], input.nowIso)
    return {
      id,
      title: String(row.title),
      parents: parentsBySubtopic.get(id) ?? [],
      subtopics,
      related: relatedById.get(id) ?? [],
      prerequisites: prerequisitesBySource.get(id) ?? [],
      tags: JSON.parse(String(row.tags_json)) as string[],
      score: isParent ? null : (leafScoreById.get(id) ?? 0),
      breadth: metrics ? metrics.breadth : null,
      depth: metrics ? metrics.depth : null,
      selfAssessed: Number(row.self_assessed) === 1,
      due: review.due,
      nextReviewAt: review.nextReviewAt,
      notes: String(row.notes),
      running: input.runningIds.has(id),
      lastChatAt: input.lastChatByTopic.get(id) ?? null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }
  })
}

export function queryObjectives(database: Database, topicId: string, nowIso: string): Learn.LearnObjective[] {
  const rows = database.prepare('SELECT * FROM learn_objectives WHERE topic_id = ? ORDER BY position').all(topicId) as Row[]
  return rows.map(row => toObjective(row, nowIso))
}

export function syncTopicObjectives(
  database: Database,
  topicId: string,
  state: { drafts: readonly Learn.LearnObjectiveDraft[]; existing: readonly Learn.LearnObjective[]; now: string },
): void {
  const cleaned = validateObjectiveDrafts(state.drafts)
  const keyOf = (label: string) => normalizeTopicTitle(label) || label.toLowerCase()
  const byKey = new Map(state.existing.map(item => [keyOf(item.label), item]))
  const matchedIds = new Set(cleaned.map(draft => byKey.get(keyOf(draft.label))?.id).filter((id): id is number => id !== undefined))
  for (const item of state.existing) {
    if (!matchedIds.has(item.id)) database.prepare('DELETE FROM learn_objectives WHERE id = ?').run(item.id)
  }
  database.prepare('UPDATE learn_objectives SET position = id + 1000 WHERE topic_id = ?').run(topicId)
  const updateSql = 'UPDATE learn_objectives SET position = ?, label = ?, pass_bar = ?, updated_at = ? WHERE id = ?'
  const insertSql =
    "INSERT INTO learn_objectives (topic_id, position, label, pass_bar, state, updated_at) VALUES (?, ?, ?, ?, 'untested', ?)"
  for (const [position, draft] of cleaned.entries()) {
    const match = byKey.get(keyOf(draft.label))
    if (match && matchedIds.has(match.id)) database.prepare(updateSql).run(position, draft.label, draft.passBar, state.now, match.id)
    else database.prepare(insertSql).run(topicId, position, draft.label, draft.passBar, state.now)
  }
  database.prepare('UPDATE learn_topics SET updated_at = ? WHERE id = ?').run(state.now, topicId)
}

export function applyObjectiveUpdate(
  database: Database,
  input: Learn.UpdateObjectiveInput,
  context: { current: Learn.LearnObjective; userMessage: string; isLeaf: boolean; now: string },
): { objective: Learn.LearnObjective; event: Learn.LearnObjectiveEvent } {
  const turnId = input.turnId ?? null
  const turnCheckSql = `SELECT 1 FROM learn_objective_events WHERE objective_id = ? AND turn_id = ? AND ((previous_state = 'untested' AND state IN ('limited', 'proficient')) OR (previous_state = 'limited' AND state = 'proficient'))`
  const alreadyUpdatedInTurn = turnId !== null && Boolean(database.prepare(turnCheckSql).get(context.current.id, turnId))
  const verdict = checkObjectiveUpdate({
    previousState: context.current.state,
    nextState: input.state,
    quote: input.quote,
    rationale: input.rationale,
    userMessage: context.userMessage,
    quickCheck: input.quickCheck ?? false,
    alreadyUpdatedInTurn,
    isLeaf: context.isLeaf,
  })
  if (!verdict.ok) throw new Error(verdict.error)
  const quote = input.quote.trim()
  const rationale = input.rationale.trim()
  const schedule = scheduleObjectiveReview({
    lastTestedAt: context.current.lastTestedAt,
    nextReviewAt: context.current.nextReviewAt,
    reviewStreak: context.current.reviewStreak,
    previousState: context.current.state,
    state: input.state,
    now: context.now,
  })
  const updateSql =
    'UPDATE learn_objectives SET state = ?, last_tested_at = ?, next_review_at = ?, review_streak = ?, evidence_quote = ?, rationale = ?, updated_at = ? WHERE id = ?'
  database
    .prepare(updateSql)
    .run(
      input.state,
      schedule.lastTestedAt,
      schedule.nextReviewAt,
      schedule.reviewStreak,
      quote || null,
      rationale,
      context.now,
      context.current.id,
    )
  const eventSql =
    'INSERT INTO learn_objective_events (objective_id, topic_id, turn_id, previous_state, state, quote, rationale, quick_check, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *'
  const eventRow = database
    .prepare(eventSql)
    .get(
      context.current.id,
      context.current.topicId,
      turnId,
      context.current.state,
      input.state,
      quote,
      rationale,
      Number(Boolean(input.quickCheck)),
      context.now,
    ) as Row
  database.prepare('UPDATE learn_topics SET updated_at = ? WHERE id = ?').run(context.now, context.current.topicId)
  const updatedObj = database.prepare('SELECT * FROM learn_objectives WHERE id = ?').get(context.current.id) as Row
  return { objective: toObjective(updatedObj, context.now), event: toObjectiveEvent(eventRow) }
}

export function insertLearnEdge(database: Database, edge: { sourceId: string; targetId: string; kind: Learn.LearnEdgeKind }): void {
  const { sourceId, targetId, kind } = edge
  if (sourceId === targetId) throw new Error('A topic cannot link to itself.')
  if (kind === 'related') {
    const [first, second] = sourceId < targetId ? [sourceId, targetId] : [targetId, sourceId]
    database
      .prepare(`INSERT INTO learn_edges (source_id, target_id, kind) VALUES (?, ?, 'related') ON CONFLICT DO NOTHING`)
      .run(first, second)
    return
  }
  const rows = database.prepare('SELECT source_id, target_id FROM learn_edges WHERE kind = ?').all(kind) as Row[]
  const edges = new Map<string, string[]>()
  for (const row of rows) pushMap(edges, String(row.source_id), String(row.target_id))
  if (reachesTopic(edges, targetId, sourceId)) {
    throw new Error(`Cannot add ${kind} edge from ${sourceId} to ${targetId}: it would create a cycle.`)
  }
  database
    .prepare('INSERT INTO learn_edges (source_id, target_id, kind) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
    .run(sourceId, targetId, kind)
}

export function upsertLearnSession(
  database: Database,
  scope: Learn.LearnScope,
  state: ModelChoice & { nativeSessionId: string | null; sessionTurns: number; now: string },
): Learn.LearnSession {
  const sql =
    'INSERT INTO learn_sessions (scope, engine, model, effort, native_session_id, session_turns, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (scope) DO UPDATE SET engine = excluded.engine, model = excluded.model, effort = excluded.effort, native_session_id = excluded.native_session_id, session_turns = excluded.session_turns, updated_at = excluded.updated_at RETURNING *'
  const row = database
    .prepare(sql)
    .get(scope, state.engine, state.model, state.effort, state.nativeSessionId, state.sessionTurns, state.now) as Row
  return toSession(row)
}

export function insertLearnTurn(
  database: Database,
  input: Learn.StartLearnTurn,
  nowIso: string,
): { turn: Learn.LearnTurn; created: boolean } {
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
  current: Learn.LearnTurn,
  context: { scope: Learn.LearnScope; ending: Learn.LearnTurnEnding; now: string },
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
