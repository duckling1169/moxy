import { describe, expect, it } from 'vitest'

import { matchesTopic } from '../contracts/learn.js'
import { cleanTags, findMatchingTopic, findSimilarTopics, normalizeTopicTitle } from './topic-index.js'

describe('topic-index', () => {
  it('normalizes case, punctuation, whitespace, leading "the", and simple plurals', () => {
    expect(cleanTags([' Rust ', 'rust', 'Rust', ''])).toEqual(['Rust', 'rust'])
    expect(normalizeTopicTitle('  The   Roman   Empires! ')).toBe('roman empire')
    expect(normalizeTopicTitle('roman-empire')).toBe('roman empire')
    expect(normalizeTopicTitle('Vectors')).toBe('vector')
    expect(normalizeTopicTitle('Vector')).toBe('vector')
    expect(normalizeTopicTitle('Categories & Theories')).toBe('category theory')
    expect(normalizeTopicTitle('Category Theory')).toBe('category theory')
    expect(normalizeTopicTitle('Matrices')).toBe('matrix')
    expect(normalizeTopicTitle('Matrix')).toBe('matrix')
    expect(normalizeTopicTitle('Indexes')).toBe('index')
    expect(normalizeTopicTitle('Indices')).toBe('index')
    expect(normalizeTopicTitle("Bayes' Theorem")).toBe('bayes theorem')
    expect(normalizeTopicTitle('Bayes theorem')).toBe('bayes theorem')
    expect(normalizeTopicTitle('C++')).toBe('c++')
    expect(normalizeTopicTitle('C#')).toBe('c#')
  })

  it('finds exact normalized matches across plural, article, and punctuation variants', () => {
    const topics = [
      { id: 't1', title: 'Roman Empire' },
      { id: 't2', title: 'DataFrames' },
      { id: 't3', title: "Bayes' theorem" },
    ]
    expect(findMatchingTopic(topics, 'The Roman Empires')?.id).toBe('t1')
    expect(findMatchingTopic(topics, 'dataframe')?.id).toBe('t2')
    expect(findMatchingTopic(topics, 'bayes-theorem')?.id).toBe('t3')
    expect(findMatchingTopic(topics, 'Quantum Mechanics')).toBeNull()
  })

  it('searches for similar topics by normalized title and tags', () => {
    const topics = [
      { id: 'rust-own', title: 'Ownership and borrowing', tags: ['Rust'] },
      { id: 'mem-own', title: 'Memory ownership', tags: ['Systems'] },
      { id: 'bayes', title: "Bayes' theorem", tags: ['Probability'] },
      { id: 'cond', title: 'Conditional probability', tags: ['Probability'] },
      { id: 'ren', title: 'Renaissance painting', tags: ['Arts'] },
    ]
    const ownershipMatches = findSimilarTopics(topics, 'Rust ownership', 3)
    expect(ownershipMatches.length).toBeGreaterThanOrEqual(2)
    expect(ownershipMatches.map(item => item.topic.id)).toContain('rust-own')
    expect(ownershipMatches.map(item => item.topic.id)).toContain('mem-own')

    const bayesMatches = findSimilarTopics(topics, 'Bayesian theorem', 2)
    expect(bayesMatches[0]?.topic.id).toBe('bayes')

    expect(matchesTopic({ title: 'Ownership and borrowing', tags: ['Rust'] }, 'rust')).toBe(true)
    expect(matchesTopic({ title: 'Ownership and borrowing', tags: ['Rust'] }, 'calculus')).toBe(false)
  })
})
