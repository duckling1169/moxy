import { describe, expect, it } from 'vitest'

import { LEARN_AREAS } from '../../../src/contracts/learn'
import type { LearnTopic } from '../../../src/contracts/learn'
import { groupLearnTopics, topicGroup } from './learn-sidebar'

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
    selfAssessed: overrides.selfAssessed ?? false,
    due: overrides.due ?? false,
    nextReviewAt: overrides.nextReviewAt ?? null,
    notes: overrides.notes ?? '',
    running: overrides.running ?? false,
    lastChatAt: overrides.lastChatAt ?? null,
    createdAt: '2026-11-20T12:00:00.000Z',
    updatedAt: '2026-11-20T12:00:00.000Z',
  }
}

describe('topicGroup', () => {
  it('classifies score 100 as proficient, 0 or null as untested, and everything else as limited', () => {
    expect(topicGroup({ score: 100 })).toBe('proficient')
    expect(topicGroup({ score: 0 })).toBe('untested')
    expect(topicGroup({ score: null })).toBe('untested')
    expect(topicGroup({ score: 1 })).toBe('limited')
    expect(topicGroup({ score: 50 })).toBe('limited')
    expect(topicGroup({ score: 99 })).toBe('limited')
  })
})

describe('groupLearnTopics', () => {
  const now = Date.parse('2026-11-22T12:00:00.000Z')

  it('excludes areas and parent topics, and returns total 0 when no leaf topics exist', () => {
    const areas = LEARN_AREAS.map(area => makeTopic(area.id, { title: area.title }))
    const grouped = groupLearnTopics(areas, now)
    expect(grouped.total).toBe(0)
    expect(grouped.limited).toEqual([])
    expect(grouped.untested).toEqual({ recent: [], older: [] })
    expect(grouped.proficient).toEqual([])
  })

  it('groups leaf topics, attaches first parent title, sorts by lastChatAt then title, and splits recent untested', () => {
    const topics: LearnTopic[] = [
      makeTopic('computing-information', { title: 'Computing & Information', subtopics: ['python', 'http'], score: null }),
      makeTopic('science', { title: 'Science', subtopics: ['physics'], score: null }),
      makeTopic('python', { title: 'Python', parents: ['computing-information'], subtopics: ['decorators', 'generators'], score: null }),
      makeTopic('decorators', {
        title: 'Decorators',
        parents: ['python', 'computing-information'],
        score: 50,
        lastChatAt: '2026-11-22T10:00:00.000Z',
      }),
      makeTopic('generators', {
        title: 'Generators',
        parents: ['python'],
        score: 75,
        lastChatAt: '2026-11-22T11:30:00.000Z',
      }),
      makeTopic('closures', { title: 'Closures', parents: ['python'], score: 33 }),
      makeTopic('async', { title: 'Async IO', parents: ['python'], score: 17 }),
      makeTopic('http', {
        title: 'HTTP',
        parents: ['computing-information'],
        score: 100,
        lastChatAt: '2026-11-21T09:00:00.000Z',
      }),
      makeTopic('dns', { title: 'DNS', parents: ['computing-information'], score: 100 }),
      makeTopic('physics', {
        title: 'Physics',
        parents: ['science'],
        score: 0,
        lastChatAt: '2026-11-16T12:00:00.000Z',
      }),
      makeTopic('optics', {
        title: 'Optics',
        parents: ['science'],
        score: 0,
        lastChatAt: '2026-11-15T11:59:59.000Z',
      }),
      makeTopic('acoustics', { title: 'Acoustics', parents: ['science'], score: null }),
      makeTopic('standalone', { title: 'Standalone', score: 0 }),
    ]

    const grouped = groupLearnTopics(topics, now)
    expect(grouped.total).toBe(10)
    expect(grouped.limited.map(entry => [entry.topic.id, entry.parentTitle])).toEqual([
      ['generators', 'Python'],
      ['decorators', 'Python'],
      ['async', 'Python'],
      ['closures', 'Python'],
    ])
    expect(grouped.untested.recent.map(entry => [entry.topic.id, entry.parentTitle])).toEqual([['physics', 'Science']])
    expect(grouped.untested.older.map(entry => [entry.topic.id, entry.parentTitle])).toEqual([
      ['optics', 'Science'],
      ['acoustics', 'Science'],
      ['standalone', null],
    ])
    expect(grouped.proficient.map(entry => [entry.topic.id, entry.parentTitle])).toEqual([
      ['http', 'Computing & Information'],
      ['dns', 'Computing & Information'],
    ])
  })
})
