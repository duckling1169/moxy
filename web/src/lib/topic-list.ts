import { matchesTopic } from '../../../src/contracts/learn'
import type { LearnTopic } from '../../../src/contracts/learn'
import { topicGroup } from './learn-sidebar'
import type { LearnTopicGroup } from './learn-sidebar'

export type TopicSortKey = 'recent' | 'score' | 'breadth' | 'depth'
export type SortDirection = 'desc' | 'asc'
export type TopicKindFilter = 'all' | 'leaves' | 'parents'
export type TopicStatusFilter = LearnTopicGroup

export const TOPIC_SORT_OPTIONS: readonly { value: TopicSortKey; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'score', label: 'Score' },
  { value: 'breadth', label: 'Breadth' },
  { value: 'depth', label: 'Depth' },
]

export const TOPIC_STATUS_OPTIONS: readonly { value: TopicStatusFilter; label: string }[] = [
  { value: 'proficient', label: 'Proficient' },
  { value: 'limited', label: 'Limited' },
  { value: 'untested', label: 'Untested' },
]

export type TopicListOptions = {
  query: string
  statuses: ReadonlySet<TopicStatusFilter>
  kind: TopicKindFilter
  sort: TopicSortKey
  direction: SortDirection
}

export function topicStatus(topic: LearnTopic): TopicStatusFilter {
  if (topic.subtopics.length === 0) return topicGroup(topic)
  if (topic.breadth === 100 && topic.depth === 100) return 'proficient'
  if ((topic.breadth ?? 0) === 0 && (topic.depth ?? 0) === 0) return 'untested'
  return 'limited'
}

export function topicMetric(topic: LearnTopic, sort: Exclude<TopicSortKey, 'recent'>): number {
  if (topic.subtopics.length === 0) return topic.score ?? 0
  if (sort === 'breadth') return topic.breadth ?? 0
  return topic.depth ?? 0
}

function compareRecent(a: LearnTopic, b: LearnTopic, direction: SortDirection): number {
  const aAt = a.lastChatAt ? Date.parse(a.lastChatAt) : null
  const bAt = b.lastChatAt ? Date.parse(b.lastChatAt) : null
  if (aAt !== null && bAt !== null && aAt !== bAt) {
    return direction === 'desc' ? bAt - aAt : aAt - bAt
  }
  if (aAt !== null && bAt === null) return -1
  if (aAt === null && bAt !== null) return 1
  return a.title.localeCompare(b.title)
}

function compareMetric(a: LearnTopic, b: LearnTopic, options: { sort: Exclude<TopicSortKey, 'recent'>; direction: SortDirection }): number {
  const aVal = topicMetric(a, options.sort)
  const bVal = topicMetric(b, options.sort)
  if (aVal !== bVal) return options.direction === 'desc' ? bVal - aVal : aVal - bVal
  return a.title.localeCompare(b.title)
}

function matchesKind(topic: LearnTopic, kind: TopicKindFilter): boolean {
  if (kind === 'leaves') return topic.subtopics.length === 0
  if (kind === 'parents') return topic.subtopics.length > 0
  return true
}

export function filterAndSortTopics(topics: readonly LearnTopic[], options: TopicListOptions): LearnTopic[] {
  const filtered = topics.filter(topic => {
    if (!matchesTopic(topic, options.query)) return false
    if (!matchesKind(topic, options.kind)) return false
    if (options.statuses.size > 0 && !options.statuses.has(topicStatus(topic))) return false
    return true
  })
  return filtered.sort((a, b) =>
    options.sort === 'recent'
      ? compareRecent(a, b, options.direction)
      : compareMetric(a, b, { sort: options.sort, direction: options.direction }),
  )
}
