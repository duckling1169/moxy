import { describe, expect, it } from 'vitest'

import type { LearnTopic } from '../../../src/contracts/learn'
import { filterAndSortTopics, topicMetric, topicStatus } from './topic-list'
import type { TopicListOptions } from './topic-list'

function makeTopic(id: string, overrides: Partial<LearnTopic> = {}): LearnTopic {
  return {
    id,
    title: overrides.title ?? id,
    parents: overrides.parents ?? [],
    subtopics: overrides.subtopics ?? [],
    related: overrides.related ?? [],
    prerequisites: overrides.prerequisites ?? [],
    tags: overrides.tags ?? [],
    score: overrides.score === undefined ? 0 : overrides.score,
    breadth: overrides.breadth ?? null,
    depth: overrides.depth ?? null,
    selfAssessed: false,
    due: false,
    nextReviewAt: null,
    notes: '',
    running: false,
    lastChatAt: overrides.lastChatAt ?? null,
    createdAt: '2026-11-20T12:00:00.000Z',
    updatedAt: '2026-11-20T12:00:00.000Z',
  }
}

const defaults: TopicListOptions = {
  query: '',
  statuses: new Set(),
  kind: 'all',
  sort: 'recent',
  direction: 'desc',
}

describe('topic list filtering and sorting', () => {
  const leafProficient = makeTopic('sql', { title: 'SQL', score: 100, lastChatAt: '2026-11-25T10:00:00.000Z' })
  const leafLimited = makeTopic('groupby', { title: 'groupby', score: 48, lastChatAt: '2026-11-26T10:00:00.000Z' })
  const leafUntested = makeTopic('memory', { title: 'Memory', score: 0, lastChatAt: null })
  const parentProficient = makeTopic('web', {
    title: 'Web',
    subtopics: ['sql'],
    score: null,
    breadth: 100,
    depth: 100,
    lastChatAt: '2026-11-24T10:00:00.000Z',
  })
  const parentLimited = makeTopic('pandas', {
    title: 'pandas',
    subtopics: ['groupby', 'memory'],
    score: null,
    breadth: 50,
    depth: 82,
    lastChatAt: null,
  })
  const parentUntested = makeTopic('rust', {
    title: 'Rust',
    subtopics: ['memory'],
    score: null,
    breadth: 0,
    depth: 0,
    lastChatAt: null,
  })
  const all = [leafProficient, leafLimited, leafUntested, parentProficient, parentLimited, parentUntested]

  it('classifies leaf and parent topics into proficient, limited, and untested', () => {
    expect(topicStatus(leafProficient)).toBe('proficient')
    expect(topicStatus(leafLimited)).toBe('limited')
    expect(topicStatus(leafUntested)).toBe('untested')
    expect(topicStatus(parentProficient)).toBe('proficient')
    expect(topicStatus(parentLimited)).toBe('limited')
    expect(topicStatus(parentUntested)).toBe('untested')
  })

  it('uses single score for both breadth and depth on leaves, and breadth/depth on parents', () => {
    expect(topicMetric(leafLimited, 'score')).toBe(48)
    expect(topicMetric(leafLimited, 'breadth')).toBe(48)
    expect(topicMetric(leafLimited, 'depth')).toBe(48)
    expect(topicMetric(parentLimited, 'breadth')).toBe(50)
    expect(topicMetric(parentLimited, 'depth')).toBe(82)
    expect(topicMetric(parentLimited, 'score')).toBe(82)
  })

  it('sorts by recent chat high-first and low-first, keeping never-chatted topics last', () => {
    const desc = filterAndSortTopics(all, { ...defaults, sort: 'recent', direction: 'desc' })
    expect(desc.map(t => t.id)).toEqual(['groupby', 'sql', 'web', 'memory', 'pandas', 'rust'])

    const asc = filterAndSortTopics(all, { ...defaults, sort: 'recent', direction: 'asc' })
    expect(asc.map(t => t.id)).toEqual(['web', 'sql', 'groupby', 'memory', 'pandas', 'rust'])
  })

  it('sorts by score, breadth, and depth in both directions', () => {
    const byBreadthDesc = filterAndSortTopics(all, { ...defaults, sort: 'breadth', direction: 'desc' })
    expect(byBreadthDesc.map(t => t.id)).toEqual(['sql', 'web', 'pandas', 'groupby', 'memory', 'rust'])

    const byDepthDesc = filterAndSortTopics(all, { ...defaults, sort: 'depth', direction: 'desc' })
    expect(byDepthDesc.map(t => t.id)).toEqual(['sql', 'web', 'pandas', 'groupby', 'memory', 'rust'])

    const byScoreAsc = filterAndSortTopics(all, { ...defaults, sort: 'score', direction: 'asc' })
    expect(byScoreAsc.map(t => t.id)).toEqual(['memory', 'rust', 'groupby', 'pandas', 'sql', 'web'])
  })

  it('combines status chips with leaves-only and parents-only filters', () => {
    const limitedAndUntested = filterAndSortTopics(all, {
      ...defaults,
      statuses: new Set(['limited', 'untested']),
    })
    expect(limitedAndUntested.map(t => t.id)).toEqual(['groupby', 'memory', 'pandas', 'rust'])

    const leavesOnly = filterAndSortTopics(all, {
      ...defaults,
      statuses: new Set(['proficient', 'limited']),
      kind: 'leaves',
    })
    expect(leavesOnly.map(t => t.id)).toEqual(['groupby', 'sql'])

    const parentsOnly = filterAndSortTopics(all, {
      ...defaults,
      kind: 'parents',
      sort: 'breadth',
      direction: 'desc',
    })
    expect(parentsOnly.map(t => t.id)).toEqual(['web', 'pandas', 'rust'])
  })
})
