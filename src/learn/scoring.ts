import type { Recovery } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import type { Engine } from '../contracts/engines.js'
import type {
  LearnEdgeKind,
  LearnObjective,
  LearnObjectiveDraft,
  LearnObjectiveEvent,
  LearnObjectiveState,
  LearnScope,
  LearnSession,
  LearnTopic,
  LearnTurn,
} from '../contracts/learn.js'
import { numberOrNull, textOrNull, turnFields } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import { isTopicDue } from './schedule.js'

export const MIN_OBJECTIVES = 3
export const MAX_OBJECTIVES = 8
export const RETENTION_GATE_MS = 24 * 60 * 60 * 1000

export type ParentMetrics = { coverage: number; strength: number }

export type ObjectiveUpdateCheck = {
  previousState: LearnObjectiveState
  nextState: LearnObjectiveState
  quote: string
  rationale: string
  userMessage: string
  unaidedAt: string | null
  now: string
  placement?: boolean
  alreadyUpdatedInTurn?: boolean
  isLeaf?: boolean
}

export type ObjectiveUpdateVerdict = { ok: true; unaidedAt: string | null } | { ok: false; error: string }

export function isObjectiveState(value: number): value is LearnObjectiveState {
  return value === 0 || value === 1 || value === 2 || value === 3
}

export function leafScore(states: readonly LearnObjectiveState[]): number {
  if (states.length === 0) return 0
  const sum = states.reduce<number>((total, state) => total + state, 0)
  return Math.round((sum / (states.length * 3)) * 100)
}

export function parentMetrics(leafScores: readonly number[]): ParentMetrics {
  if (leafScores.length === 0) return { coverage: 0, strength: 0 }
  const started = leafScores.filter(score => score > 0)
  const coverage = Math.round((started.length / leafScores.length) * 100)
  const strength = started.length === 0 ? 0 : Math.round(started.reduce((total, score) => total + score, 0) / started.length)
  return { coverage, strength }
}

export function descendantLeafScores(
  parentId: string,
  childrenByParent: ReadonlyMap<string, readonly string[]>,
  leafScoreById: ReadonlyMap<string, number>,
): number[] {
  const visited = new Set<string>([parentId])
  const queue = [...(childrenByParent.get(parentId) ?? [])]
  const scores: number[] = []
  for (const current of queue) {
    if (visited.has(current)) continue
    visited.add(current)
    const children = childrenByParent.get(current) ?? []
    if (children.length === 0) scores.push(leafScoreById.get(current) ?? 0)
    else queue.push(...children)
  }
  return scores
}

export function reachesNode(edges: ReadonlyMap<string, readonly string[]>, startId: string, goalId: string): boolean {
  const visited = new Set<string>()
  const queue = [startId]
  for (const current of queue) {
    if (current === goalId) return true
    if (visited.has(current)) continue
    visited.add(current)
    queue.push(...(edges.get(current) ?? []))
  }
  return false
}

export function buildLearnTopics(input: {
  rows: readonly Row[]
  edges: readonly Row[]
  states: readonly Row[]
  runningIds: ReadonlySet<string>
  nowIso: string
}): LearnTopic[] {
  const parentsByChild = new Map<string, string[]>()
  const childrenByParent = new Map<string, string[]>()
  const relatedById = new Map<string, string[]>()
  const needsBySource = new Map<string, string[]>()
  for (const edge of input.edges) {
    const source = String(edge.source_id)
    const target = String(edge.target_id)
    const kind = String(edge.kind) as LearnEdgeKind
    if (kind === 'parent') {
      pushMap(parentsByChild, target, source)
      pushMap(childrenByParent, source, target)
    } else if (kind === 'related') {
      pushMap(relatedById, source, target)
      pushMap(relatedById, target, source)
    } else pushMap(needsBySource, source, target)
  }
  const statesByTopic = new Map<string, LearnObjectiveState[]>()
  for (const row of input.states) pushMap(statesByTopic, String(row.topic_id), Number(row.state) as LearnObjectiveState)
  const leafScoreById = new Map<string, number>()
  for (const row of input.rows) {
    const id = String(row.id)
    if ((childrenByParent.get(id) ?? []).length === 0) leafScoreById.set(id, leafScore(statesByTopic.get(id) ?? []))
  }
  return input.rows.map(row => {
    const id = String(row.id)
    const isParent = (childrenByParent.get(id) ?? []).length > 0
    const metrics = isParent ? parentMetrics(descendantLeafScores(id, childrenByParent, leafScoreById)) : null
    const nextReviewAt = isParent ? null : textOrNull(row, 'next_review_at')
    return {
      id,
      title: String(row.title),
      parents: parentsByChild.get(id) ?? [],
      related: relatedById.get(id) ?? [],
      needs: needsBySource.get(id) ?? [],
      tags: JSON.parse(String(row.tags_json)) as string[],
      score: isParent ? null : (leafScoreById.get(id) ?? 0),
      coverage: metrics ? metrics.coverage : null,
      strength: metrics ? metrics.strength : null,
      selfAssessed: Number(row.self_assessed) === 1,
      due: !isParent && isTopicDue(nextReviewAt, input.nowIso),
      nextReviewAt,
      notes: String(row.notes),
      running: input.runningIds.has(id),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }
  })
}

export function pushMap<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

export const toObjective = (row: Row): LearnObjective => ({
  id: Number(row.id),
  topicId: String(row.topic_id),
  position: Number(row.position),
  label: String(row.label),
  passBar: String(row.pass_bar),
  state: Number(row.state) as LearnObjectiveState,
  unaidedAt: textOrNull(row, 'unaided_at'),
  evidenceQuote: textOrNull(row, 'evidence_quote'),
  rationale: textOrNull(row, 'rationale'),
  updatedAt: String(row.updated_at),
})

export const toObjectiveEvent = (row: Row): LearnObjectiveEvent => ({
  id: Number(row.id),
  objectiveId: Number(row.objective_id),
  topicId: String(row.topic_id),
  turnId: numberOrNull(row, 'turn_id'),
  previousState: Number(row.previous_state) as LearnObjectiveState,
  state: Number(row.state) as LearnObjectiveState,
  quote: String(row.quote),
  rationale: String(row.rationale),
  placement: Number(row.placement) === 1,
  createdAt: String(row.created_at),
})

export const toSession = (row: Row): LearnSession => ({
  scope: String(row.scope) as LearnScope,
  engine: String(row.engine) as Engine,
  model: textOrNull(row, 'model'),
  effort: textOrNull(row, 'effort'),
  nativeSessionId: textOrNull(row, 'native_session_id'),
  sessionTurns: Number(row.session_turns),
  updatedAt: String(row.updated_at),
})

export const toLearnTurn = (row: Row): LearnTurn => ({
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

export function validateObjectiveDrafts(drafts: readonly LearnObjectiveDraft[]): LearnObjectiveDraft[] {
  if (drafts.length < MIN_OBJECTIVES || drafts.length > MAX_OBJECTIVES) {
    throw new Error(`A leaf topic must have between ${MIN_OBJECTIVES} and ${MAX_OBJECTIVES} objectives (received ${drafts.length}).`)
  }
  const seen = new Set<string>()
  return drafts.map((draft, index) => {
    const label = draft.label.trim()
    const passBar = draft.passBar.trim()
    if (!label) throw new Error(`Objective ${index + 1} label cannot be empty.`)
    if (!passBar) throw new Error(`Objective ${index + 1} pass_bar cannot be empty.`)
    if (/[\r\n]/.test(passBar)) throw new Error(`Objective ${index + 1} pass_bar must be a single line.`)
    const key = normalizeForMatch(label)
    if (seen.has(key)) throw new Error(`Duplicate objective label "${label}".`)
    seen.add(key)
    return { label, passBar }
  })
}

export function quoteMatchesMessage(quote: string, userMessage: string): boolean {
  const normalizedQuote = normalizeForMatch(quote)
  if (!normalizedQuote) return false
  return normalizeForMatch(userMessage).includes(normalizedQuote)
}

export function checkObjectiveUpdate(input: ObjectiveUpdateCheck): ObjectiveUpdateVerdict {
  if (input.isLeaf === false) {
    return { ok: false, error: 'Only leaf topics have objectives; parent topics derive coverage and strength from descendant leaves.' }
  }
  if (!isObjectiveState(input.nextState)) {
    return { ok: false, error: 'Objective state must be 0 (not shown), 1 (with help), 2 (unaided), or 3 (retained).' }
  }
  if (!input.rationale.trim()) {
    return { ok: false, error: 'A rationale is required for every objective update.' }
  }
  if (input.nextState <= input.previousState) {
    return { ok: true, unaidedAt: nextUnaidedAt(input.nextState, input.unaidedAt, input.now) }
  }
  const increaseError = checkIncreaseRules(input)
  if (increaseError) return { ok: false, error: increaseError }
  return { ok: true, unaidedAt: nextUnaidedAt(input.nextState, input.unaidedAt, input.now) }
}

function checkIncreaseRules(input: ObjectiveUpdateCheck): string | null {
  if (!input.quote.trim()) return "Increasing an objective state requires an exact quote from the learner's current message."
  if (!quoteMatchesMessage(input.quote, input.userMessage)) {
    return "The evidence quote must appear in the learner's current message (case and whitespace insensitive)."
  }
  if (input.alreadyUpdatedInTurn) return 'Each objective can be raised at most once per turn.'
  if (input.placement) {
    return input.nextState > 2
      ? 'Placement checks can advance an objective to at most state 2 (unaided); state 3 (retained) requires delayed recall after 24 hours.'
      : null
  }
  if (input.nextState - input.previousState > 1) {
    return `An objective can advance by at most 1 state per turn (attempted ${input.previousState} to ${input.nextState}); pass placement=true during prerequisite diagnosis to jump to state 2.`
  }
  if (input.nextState === 3 && !hasElapsedRetentionGate(input.unaidedAt, input.now)) {
    return 'State 3 (retained) requires the objective to have reached state 2 (unaided) at least 24 hours earlier on the server clock.'
  }
  return null
}

function hasElapsedRetentionGate(unaidedAt: string | null, now: string): boolean {
  if (!unaidedAt) return false
  const elapsed = Date.parse(now) - Date.parse(unaidedAt)
  return Number.isFinite(elapsed) && elapsed >= RETENTION_GATE_MS
}

function nextUnaidedAt(state: LearnObjectiveState, existing: string | null, now: string): string | null {
  return state < 2 ? null : (existing ?? now)
}

function normalizeForMatch(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}
