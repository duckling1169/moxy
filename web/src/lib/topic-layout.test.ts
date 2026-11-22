import { describe, expect, it } from 'vitest'

import { LEARN_AREAS } from '../../../src/contracts/learn'
import type { LearnTopic } from '../../../src/contracts/learn'
import { initialLearnTopics, topicRequest } from '../preview/learn'
import { nextUpTopics, settleTopics, testedAgo } from './topic-layout'
import { fitMapView, MAP_SAFE_INSETS, overlapArea, placeTopicLabels, zoomControlsBox } from './topic-view'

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

describe('settled topic map', () => {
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
    const map = settleTopics([math, cs, python, ml])
    expect(map.topics).toHaveLength(4)
    expect(map.links).toHaveLength(3)
    expect(map.topics.find(item => item.id === 'ml')?.degree).toBe(2)
    expect(map.prerequisites).toHaveLength(1)
    expect(map.prerequisites[0]?.source.id).toBe('python')
    expect(map.prerequisites[0]?.target.id).toBe('ml')
  })

  for (const topics of [initialLearnTopics, topicRequest('Learn Rust', initialLearnTopics).topics]) {
    it(`keeps ${topics.length} topics and their links separated before first paint`, () => {
      const map = settleTopics(topics)
      for (const size of [
        { width: 390, height: 400 },
        { width: 1016, height: 450 },
      ]) {
        const { fit: scale } = fitMapView(map.bounds, size)
        const distances = map.topics.flatMap((topic, index) =>
          map.topics.slice(index + 1).map(other => Math.hypot(topic.x - other.x, topic.y - other.y) * scale),
        )
        expect(Math.min(...distances)).toBeGreaterThan(8)
        for (const { source, target } of map.links) {
          const distance = Math.hypot(source.x - target.x, source.y - target.y)
          expect(distance * scale, `${source.id} → ${target.id}`).toBeGreaterThan(24)
          expect(distance).toBeGreaterThan((source.radius + target.radius) * 3)
        }
      }
    })
  }

  it('prevents label overlaps and fits within the safe map area for 10 Areas and dozens of topics', () => {
    const areaTopics = LEARN_AREAS.map(area => makeTopic(area.id, { title: area.title }))
    const areaWithBranches = [
      ...areaTopics.map(topic =>
        topic.id === 'computing-information'
          ? { ...topic, subtopics: ['rust', 'rust-foundations', 'compilers', 'compilers-foundations'], score: null, breadth: 50, depth: 17 }
          : topic,
      ),
      makeTopic('rust-foundations', { title: 'Rust Foundations', parents: ['computing-information'] }),
      makeTopic('rust', { title: 'Rust', parents: ['computing-information'], prerequisites: ['rust-foundations'], score: 17 }),
      makeTopic('compilers-foundations', { title: 'Compilers Foundations', parents: ['computing-information'] }),
      makeTopic('compilers', {
        title: 'Compilers',
        parents: ['computing-information'],
        prerequisites: ['compilers-foundations'],
        score: 17,
      }),
    ]
    for (const topics of [areaTopics, areaWithBranches, initialLearnTopics]) {
      const map = settleTopics(topics)
      const visibleIds = new Set(map.topics.filter(item => map.topics.length <= 15 || item.degree >= 4).map(item => item.id))
      for (const size of [
        { width: 1016, height: 380 },
        { width: 390, height: 360 },
      ]) {
        const { fit, offsetX, offsetY } = fitMapView(map.bounds, size)
        expect(map.bounds.minX * fit + offsetX).toBeGreaterThanOrEqual(-size.width / 2 + MAP_SAFE_INSETS.left - 0.5)
        expect(map.bounds.maxX * fit + offsetX).toBeLessThanOrEqual(size.width / 2 - MAP_SAFE_INSETS.right + 0.5)
        expect(map.bounds.minY * fit + offsetY).toBeGreaterThanOrEqual(-size.height / 2 + MAP_SAFE_INSETS.top - 0.5)
        expect(map.bounds.maxY * fit + offsetY).toBeLessThanOrEqual(size.height / 2 - MAP_SAFE_INSETS.bottom + 0.5)

        const zoomBox = zoomControlsBox(size, { x: offsetX, y: offsetY })
        const labels = [...placeTopicLabels(map.topics, visibleIds, { scale: fit, avoid: [zoomBox] }).entries()]
        assertNoLabelOverlaps(labels, `${size.width}x${size.height}`)
        for (const [id, placement] of labels) {
          expect(overlapArea(placement.box, zoomBox), `${id} vs zoom controls at ${size.width}x${size.height}`).toBe(0)
        }
      }
    }
  })
})

function assertNoLabelOverlaps(
  labels: readonly [string, { box: { left: number; right: number; top: number; bottom: number } }][],
  viewport: string,
) {
  for (const [index, [idA, placementA]] of labels.entries()) {
    for (const [idB, placementB] of labels.slice(index + 1)) {
      expect(overlapArea(placementA.box, placementB.box), `${idA} vs ${idB} at ${viewport}`).toBe(0)
    }
  }
}

describe('nextUpTopics', () => {
  it('returns empty when a topic has no prerequisites', () => {
    const isolated = makeTopic('isolated')
    expect(nextUpTopics(isolated, [isolated])).toEqual([])
  })

  it('picks up to 3 lowest-score prerequisites whose own prerequisites are at 100 or empty', () => {
    const foundations = makeTopic('foundations', { title: 'Foundations', score: 100 })
    const unreadyPrereq = makeTopic('unready-prereq', { title: 'Unready prereq', score: 45 })
    const blocked = makeTopic('blocked', { title: 'Blocked', score: 5, prerequisites: ['unready-prereq'] })
    const p1 = makeTopic('p1', { title: 'Prereq 1', score: 60 })
    const p2 = makeTopic('p2', { title: 'Prereq 2', score: 10, prerequisites: ['foundations'] })
    const p3 = makeTopic('p3', { title: 'Prereq 3', score: 25 })
    const p4 = makeTopic('p4', { title: 'Prereq 4', score: 80 })
    const done = makeTopic('done', { title: 'Already Done', score: 100 })
    const target = makeTopic('target', {
      title: 'Target',
      prerequisites: ['blocked', 'p1', 'p2', 'p3', 'p4', 'done'],
    })
    const all = [foundations, unreadyPrereq, blocked, p1, p2, p3, p4, done, target]
    expect(nextUpTopics(target, all).map(item => item.id)).toEqual(['p2', 'p3', 'unready-prereq'])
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
