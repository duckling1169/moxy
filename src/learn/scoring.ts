import type { LearnObjectiveDraft, LearnObjectiveState } from '../contracts/learn.js'

export const MIN_OBJECTIVES = 3
export const MAX_OBJECTIVES = 8

export type ParentMetrics = {
  breadth: number
  depth: number
}

export type ObjectiveUpdateCheck = {
  previousState: LearnObjectiveState
  nextState: LearnObjectiveState
  quote: string
  rationale: string
  userMessage: string
  quickCheck?: boolean
  alreadyUpdatedInTurn?: boolean
  isLeaf?: boolean
}

export type ObjectiveUpdateVerdict = { ok: true } | { ok: false; error: string }

const STATE_VALUES: Readonly<Record<LearnObjectiveState, number>> = {
  untested: 0,
  limited: 0.5,
  proficient: 1,
}

const STATE_RANKS: Readonly<Record<LearnObjectiveState, number>> = {
  untested: 0,
  limited: 1,
  proficient: 2,
}

export function isObjectiveState(value: unknown): value is LearnObjectiveState {
  return value === 'untested' || value === 'limited' || value === 'proficient'
}

export function objectiveStateValue(state: LearnObjectiveState): number {
  return STATE_VALUES[state]
}

export function objectiveStateRank(state: LearnObjectiveState): number {
  return STATE_RANKS[state]
}

export function leafScore(states: readonly LearnObjectiveState[]): number {
  if (states.length === 0) return 0
  const sum = states.reduce<number>((total, state) => total + objectiveStateValue(state), 0)
  return Math.round((sum / states.length) * 100)
}

export function parentMetrics(leafScores: readonly number[]): ParentMetrics {
  if (leafScores.length === 0) return { breadth: 0, depth: 0 }
  const started = leafScores.filter(score => score > 0)
  const breadth = Math.round((started.length / leafScores.length) * 100)
  const depth = started.length === 0 ? 0 : Math.round(started.reduce((total, score) => total + score, 0) / started.length)
  return { breadth, depth }
}

export function descendantLeafScores(
  parentId: string,
  subtopicsByParent: ReadonlyMap<string, readonly string[]>,
  leafScoreById: ReadonlyMap<string, number>,
): number[] {
  const visited = new Set<string>([parentId])
  const queue = [...(subtopicsByParent.get(parentId) ?? [])]
  const scores: number[] = []
  for (const current of queue) {
    if (visited.has(current)) continue
    visited.add(current)
    const subtopics = subtopicsByParent.get(current) ?? []
    if (subtopics.length === 0) scores.push(leafScoreById.get(current) ?? 0)
    else queue.push(...subtopics)
  }
  return scores
}

export function reachesTopic(edges: ReadonlyMap<string, readonly string[]>, startId: string, goalId: string): boolean {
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

export function checkQuickCheckScope(input: {
  chatTopicId: string | null
  objectiveTopicId: string
  prerequisitesByTopic: ReadonlyMap<string, readonly string[]>
}): ObjectiveUpdateVerdict {
  if (input.chatTopicId === null) {
    return {
      ok: false,
      error: 'quickCheck=true is not allowed in Home chat; direct the user to open the target topic chat to run a quick check.',
    }
  }
  if (input.objectiveTopicId === input.chatTopicId) {
    return {
      ok: false,
      error: 'quickCheck=true is only allowed for prerequisite topics reachable from this chat topic, never for the chat topic itself.',
    }
  }
  if (!reachesTopic(input.prerequisitesByTopic, input.chatTopicId, input.objectiveTopicId)) {
    return {
      ok: false,
      error: `quickCheck=true requires topic "${input.objectiveTopicId}" to be reachable from "${input.chatTopicId}" through prerequisite links; link it with edge_create(kind="prerequisite") first.`,
    }
  }
  return { ok: true }
}

export function checkObjectiveUpdate(input: ObjectiveUpdateCheck): ObjectiveUpdateVerdict {
  if (input.isLeaf === false) {
    return { ok: false, error: 'Only leaf topics have objectives; parent topics derive breadth and depth from descendant leaves.' }
  }
  if (!isObjectiveState(input.nextState)) {
    return { ok: false, error: 'Objective state must be untested, limited, or proficient.' }
  }
  if (!input.rationale.trim()) {
    return { ok: false, error: 'A rationale is required for every objective update.' }
  }
  const previousRank = objectiveStateRank(input.previousState)
  const nextRank = objectiveStateRank(input.nextState)
  if (nextRank <= previousRank) return { ok: true }
  const increaseError = checkIncreaseRules(input, nextRank - previousRank)
  if (increaseError) return { ok: false, error: increaseError }
  return { ok: true }
}

function checkIncreaseRules(input: ObjectiveUpdateCheck, stepDelta: number): string | null {
  if (!input.quote.trim()) {
    return "Increasing an objective state requires an exact quote from the learner's current message."
  }
  if (!quoteMatchesMessage(input.quote, input.userMessage)) {
    return "The evidence quote must appear in the learner's current message (case and whitespace insensitive)."
  }
  if (input.alreadyUpdatedInTurn) {
    return 'Each objective can be raised at most once per turn.'
  }
  if (!input.quickCheck && stepDelta > 1) {
    return `An objective can advance by at most 1 state per turn (attempted ${input.previousState} to ${input.nextState}); pass quickCheck=true during a prerequisite quick check to jump straight to proficient.`
  }
  return null
}

function normalizeForMatch(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}
