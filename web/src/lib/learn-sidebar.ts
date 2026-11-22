import { LEARN_AREAS } from '../../../src/contracts/learn'
import type { LearnTopic } from '../../../src/contracts/learn'

const SEVEN_DAYS_MS = 7 * 86_400_000
const AREA_IDS = new Set<string>(LEARN_AREAS.map(area => area.id))

export type LearnTopicGroup = 'limited' | 'untested' | 'proficient'

export type SidebarTopic = {
  topic: LearnTopic
  parentTitle: string | null
}

export type GroupedLearnTopics = {
  limited: SidebarTopic[]
  untested: { recent: SidebarTopic[]; older: SidebarTopic[] }
  proficient: SidebarTopic[]
  total: number
}

export function topicGroup(topic: Pick<LearnTopic, 'score'>): LearnTopicGroup {
  if (topic.score === 100) return 'proficient'
  if (topic.score === null || topic.score === 0) return 'untested'
  return 'limited'
}

function compareTopics(a: SidebarTopic, b: SidebarTopic): number {
  const aAt = a.topic.lastChatAt ? Date.parse(a.topic.lastChatAt) : null
  const bAt = b.topic.lastChatAt ? Date.parse(b.topic.lastChatAt) : null
  if (aAt !== null && bAt !== null && aAt !== bAt) return bAt - aAt
  if (aAt !== null && bAt === null) return -1
  if (aAt === null && bAt !== null) return 1
  return a.topic.title.localeCompare(b.topic.title)
}

function isRecentChat(lastChatAt: string | null, nowMs: number): boolean {
  if (!lastChatAt) return false
  return nowMs - Date.parse(lastChatAt) <= SEVEN_DAYS_MS
}

export function groupLearnTopics(topics: readonly LearnTopic[], nowMs = Date.now()): GroupedLearnTopics {
  const titleById = new Map(topics.map(item => [item.id, item.title]))
  const limited: SidebarTopic[] = []
  const untested: SidebarTopic[] = []
  const proficient: SidebarTopic[] = []

  for (const topic of topics) {
    if (topic.subtopics.length > 0 || AREA_IDS.has(topic.id)) continue
    const firstParent = topic.parents[0]
    const entry: SidebarTopic = { topic, parentTitle: firstParent ? (titleById.get(firstParent) ?? null) : null }
    const group = topicGroup(topic)
    if (group === 'proficient') proficient.push(entry)
    else if (group === 'untested') untested.push(entry)
    else limited.push(entry)
  }

  limited.sort(compareTopics)
  untested.sort(compareTopics)
  proficient.sort(compareTopics)

  const recent: SidebarTopic[] = []
  const older: SidebarTopic[] = []
  for (const entry of untested) {
    if (isRecentChat(entry.topic.lastChatAt, nowMs)) recent.push(entry)
    else older.push(entry)
  }

  return {
    limited,
    untested: { recent, older },
    proficient,
    total: limited.length + untested.length + proficient.length,
  }
}
