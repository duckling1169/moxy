import type { OrchestratorTurn, Recovery } from './api.js'
import type { MessageAttachment } from './attachments.js'
import type { ModelChoice } from './engines.js'

export const LEARN_ROOT_TOPICS = [
  { id: 'computing-information', title: 'Computing & Information' },
  { id: 'philosophy-psychology', title: 'Philosophy & Psychology' },
  { id: 'religion', title: 'Religion' },
  { id: 'social-sciences', title: 'Social Sciences' },
  { id: 'language', title: 'Language' },
  { id: 'science', title: 'Science' },
  { id: 'technology', title: 'Technology' },
  { id: 'arts-recreation', title: 'Arts & Recreation' },
  { id: 'literature', title: 'Literature' },
  { id: 'history-geography', title: 'History & Geography' },
] as const

export type LearnEdgeKind = 'parent' | 'related' | 'needs'

export type LearnObjectiveState = 0 | 1 | 2 | 3

export type LearnObjectiveDraft = {
  label: string
  passBar: string
}

export type LearnObjective = LearnObjectiveDraft & {
  id: number
  topicId: string
  position: number
  state: LearnObjectiveState
  unaidedAt: string | null
  evidenceQuote: string | null
  rationale: string | null
  updatedAt: string
}

export type LearnObjectiveEvent = {
  id: number
  objectiveId: number
  topicId: string
  turnId: number | null
  previousState: LearnObjectiveState
  state: LearnObjectiveState
  quote: string
  rationale: string
  placement: boolean
  createdAt: string
}

export type LearnTopic = {
  id: string
  title: string
  parents: string[]
  related: string[]
  needs: string[]
  tags: string[]
  score: number | null
  coverage: number | null
  strength: number | null
  selfAssessed: boolean
  due: boolean
  nextReviewAt: string | null
  notes: string
  running: boolean
  createdAt: string
  updatedAt: string
}

export type LearnTopicIndexEntry = {
  id: string
  title: string
  normalizedTitle: string
  parents: string[]
  tags: string[]
}

export type LearnScope = 'home' | `topic:${string}`

export type LearnSession = ModelChoice & {
  scope: LearnScope
  nativeSessionId: string | null
  sessionTurns: number
  updatedAt: string
}

export type LearnTurn = OrchestratorTurn & {
  topicId: string | null
  source: string
  input: string
  attachments: MessageAttachment[]
}

export type NewLearnTopic = {
  id?: string
  title: string
  tags?: readonly string[]
  selfAssessed?: boolean
  notes?: string
  parents?: readonly string[]
  related?: readonly string[]
  needs?: readonly string[]
}

export type LearnTopicMutation = {
  title?: string
  tags?: readonly string[]
  selfAssessed?: boolean
  notes?: string
}

export type UpdateObjectiveInput = {
  objectiveId: number
  state: LearnObjectiveState
  quote: string
  rationale: string
  turnId?: number | null
  userMessage?: string
  placement?: boolean
}

export type StartLearnTurn = ModelChoice & {
  topicId: string | null
  source: string
  input: string
  attachments?: readonly MessageAttachment[]
}

export type LearnTurnEnding = {
  status: 'completed' | 'failed'
  output: string | null
  error: string | null
  nativeSessionId?: string | null
  recovery?: Recovery | null
}

export function matchesTopic(topic: Pick<LearnTopic, 'title' | 'tags'>, query: string): boolean {
  return [topic.title, ...topic.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase())
}
