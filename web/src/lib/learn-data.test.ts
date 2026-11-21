import { describe, expect, it } from 'vitest'

import { initialTopics, matchesTopic, topicRequest, topicScore } from './learn-data'

describe('Learn sample graph', () => {
  it('has shared topics, valid links and scores averaged from children', () => {
    expect(initialTopics).toHaveLength(52)
    const ids = new Set(initialTopics.map(topic => topic.id))
    expect(ids.size).toBe(52)
    for (const topic of initialTopics) {
      expect([...topic.parents, ...topic.related].every(id => id !== topic.id && ids.has(id))).toBe(true)
      expect(topicScore(topic, initialTopics)).toBeGreaterThanOrEqual(0)
      expect(topicScore(topic, initialTopics)).toBeLessThanOrEqual(100)
    }
    expect(initialTopics.find(topic => topic.id === 'tensorflow')?.parents).toEqual(['python', 'ai'])
    const pandas = initialTopics.find(topic => topic.id === 'pandas')
    const groupby = initialTopics.find(topic => topic.id === 'groupby')
    if (!pandas || !groupby) throw new Error('Expected sample topics')
    expect(topicScore(pandas, initialTopics)).toBe(63)
    expect(matchesTopic(groupby, 'DATA ANALYSIS')).toBe(true)
  })

  it('creates a connected Rust topic with micro topics and avoids repeat requests', () => {
    const result = topicRequest('I want to learn Rust', initialTopics)
    expect(result.added).toHaveLength(3)
    expect(result.added[0]?.parents).toEqual(['programming'])
    expect(result.added.slice(1).every(topic => topic.parents[0] === result.added[0]?.id)).toBe(true)
    expect(result.added.every(topic => topic.score === 0)).toBe(true)
    expect(topicRequest('learn rust', [...initialTopics, ...result.added]).added).toEqual([])
    expect(topicRequest('Hello', initialTopics).added).toEqual([])
    expect(topicRequest('Study geometry', initialTopics).added[0]?.parents).toEqual(['math'])
  })
})
