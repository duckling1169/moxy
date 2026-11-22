import { describe, expect, it } from 'vitest'

import type { LearnTopic } from '@contracts/learn'
import { initialLearnTopics, topicRequest } from '../preview/learn'
import { nextUpTopics, settleTopics, testedAgo } from './topic-layout'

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
    createdAt: '2026-11-20T12:00:00.000Z',
    updatedAt: '2026-11-20T12:00:00.000Z',
  }
}

describe('settled topic graph', () => {
  it('guards an empty topic list with finite positive extents', () => {
    const empty = settleTopics([])
    expect(empty.topics).toEqual([])
    expect(empty.links).toEqual([])
    expect(empty.prerequisites).toEqual([])
    expect(Number.isFinite(empty.extentX)).toBe(true)
    expect(Number.isFinite(empty.extentY)).toBe(true)
    expect(empty.extentX).toBeGreaterThan(0)
    expect(empty.extentY).toBeGreaterThan(0)
  })

  it('connects a topic with multiple parents and resolves directed prerequisite links', () => {
    const math = makeTopic('math', { title: 'Math', subtopics: ['ml'], score: null, breadth: 100, depth: 50 })
    const cs = makeTopic('cs', { title: 'Computing', subtopics: ['ml', 'python'], score: null, breadth: 100, depth: 50 })
    const python = makeTopic('python', { title: 'Python', parents: ['cs'], score: 80 })
    const ml = makeTopic('ml', {
      title: 'Machine Learning',
      parents: ['math', 'cs'],
      prerequisites: ['python'],
      score: 40,
    })
    const graph = settleTopics([math, cs, python, ml])
    expect(graph.topics).toHaveLength(4)
    expect(graph.links).toHaveLength(3)
    expect(graph.topics.find(item => item.id === 'ml')?.degree).toBe(2)
    expect(graph.prerequisites).toHaveLength(1)
    expect(graph.prerequisites[0]?.source.id).toBe('python')
    expect(graph.prerequisites[0]?.target.id).toBe('ml')
  })

  for (const topics of [initialLearnTopics, topicRequest('Learn Rust', initialLearnTopics).topics]) {
    it(`keeps ${topics.length} topics and their links separated before first paint`, () => {
      const graph = settleTopics(topics)
      for (const size of [
        { width: 390, height: 400 },
        { width: 1016, height: 450 },
      ]) {
        const scale = Math.min(size.width / (graph.extentX * 2), size.height / (graph.extentY * 2))
        const distances = graph.topics.flatMap((topic, index) =>
          graph.topics.slice(index + 1).map(other => Math.hypot(topic.x - other.x, topic.y - other.y) * scale),
        )
        expect(Math.min(...distances)).toBeGreaterThan(10)
        for (const { source, target } of graph.links) {
          const distance = Math.hypot(source.x - target.x, source.y - target.y)
          expect(distance * scale, `${source.id} → ${target.id}`).toBeGreaterThan(30)
          expect(distance).toBeGreaterThan((source.radius + target.radius) * 3)
        }
      }
    })
  }
})

describe('nextUpTopics', () => {
  it('returns empty when a topic has no prerequisites', () => {
    const isolated = makeTopic('isolated')
    expect(nextUpTopics(isolated, [isolated])).toEqual([])
  })

  it('picks up to 3 lowest-score prerequisites whose own prerequisites are at 100 or empty', () => {
    const foundations = makeTopic('foundations', { title: 'Foundations', score: 100 })
    const unreadyDep = makeTopic('unready-dep', { title: 'Unready Dep', score: 45 })
    const blocked = makeTopic('blocked', { title: 'Blocked', score: 5, prerequisites: ['unready-dep'] })
    const p1 = makeTopic('p1', { title: 'Prereq 1', score: 60 })
    const p2 = makeTopic('p2', { title: 'Prereq 2', score: 10, prerequisites: ['foundations'] })
    const p3 = makeTopic('p3', { title: 'Prereq 3', score: 25 })
    const p4 = makeTopic('p4', { title: 'Prereq 4', score: 80 })
    const done = makeTopic('done', { title: 'Already Done', score: 100 })
    const target = makeTopic('target', {
      title: 'Target',
      prerequisites: ['blocked', 'p1', 'p2', 'p3', 'p4', 'done'],
    })
    const all = [foundations, unreadyDep, blocked, p1, p2, p3, p4, done, target]
    expect(nextUpTopics(target, all).map(item => item.id)).toEqual(['p2', 'p3', 'unready-dep'])
  })
})

describe('testedAgo', () => {
  it('formats elapsed durations into compact relative labels', () => {
    const now = Date.parse('2026-11-22T12:00:00.000Z')
    expect(testedAgo('2026-11-22T11:59:40.000Z', now)).toBe('Tested just now')
    expect(testedAgo('2026-11-22T11:45:00.000Z', now)).toBe('Tested 15m ago')
    expect(testedAgo('2026-11-22T09:00:00.000Z', now)).toBe('Tested 3h ago')
    expect(testedAgo('2026-11-19T12:00:00.000Z', now)).toBe('Tested 3d ago')
  })
})
