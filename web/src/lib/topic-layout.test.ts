import { describe, expect, it } from 'vitest'

import { initialTopics, topicRequest } from '../components/learn-preview-data'
import { settleTopics } from './topic-layout'

describe('settled topic graph', () => {
  for (const topics of [initialTopics, [...initialTopics, ...topicRequest('Learn Rust', initialTopics).added]]) {
    it(`keeps ${topics.length} nodes and their links separated before first paint`, () => {
      const graph = settleTopics(topics)
      for (const size of [
        { width: 390, height: 400 },
        { width: 1016, height: 450 },
      ]) {
        const scale = Math.min(size.width / (graph.extentX * 2), size.height / (graph.extentY * 2))
        const distances = graph.nodes.flatMap((node, index) =>
          graph.nodes.slice(index + 1).map(other => Math.hypot(node.x - other.x, node.y - other.y) * scale),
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
