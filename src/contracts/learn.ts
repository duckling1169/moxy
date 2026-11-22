import type { Message, OrchestratorTurn, Recovery } from './api.js'
import type { MessageAttachment } from './attachments.js'
import type { ModelChoice } from './engines.js'

export const LEARN_AREAS = [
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

export const LEARN_OBJECTIVE_STATES = ['untested', 'limited', 'proficient'] as const

export type LearnObjectiveState = (typeof LEARN_OBJECTIVE_STATES)[number]

export type LearnEdgeKind = 'subtopic' | 'related' | 'prerequisite'

export type LearnObjectiveDraft = {
  label: string
  passBar: string
}

export type LearnObjective = LearnObjectiveDraft & {
  id: number
  topicId: string
  position: number
  state: LearnObjectiveState
  lastTestedAt: string | null
  nextReviewAt: string | null
  reviewStreak: number
  due: boolean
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
  quickCheck: boolean
  createdAt: string
}

export type LearnTopic = {
  id: string
  title: string
  parents: string[]
  subtopics: string[]
  related: string[]
  prerequisites: string[]
  tags: string[]
  score: number | null
  breadth: number | null
  depth: number | null
  selfAssessed: boolean
  due: boolean
  nextReviewAt: string | null
  notes: string
  running: boolean
  lastChatAt: string | null
  createdAt: string
  updatedAt: string
}

export type LearnTopicIndexEntry = {
  id: string
  title: string
  normalizedTitle: string
  parents: string[]
  subtopics: string[]
  prerequisites: string[]
  tags: string[]
}

export type LearnScope = 'home' | `topic:${string}`

export type LearnChatState = {
  topic: LearnTopic | null
  objectives: LearnObjective[]
  entries: Message[]
  running: boolean
  history: LearnObjectiveEvent[]
}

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
  subtopics?: readonly string[]
  related?: readonly string[]
  prerequisites?: readonly string[]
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
  quickCheck?: boolean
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
