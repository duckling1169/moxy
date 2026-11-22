import { describe, expect, it } from 'vitest'

import { LEARN_OBJECTIVE_STATES } from '../contracts/learn.js'
import {
  checkObjectiveUpdate,
  descendantLeafScores,
  isObjectiveState,
  leafScore,
  MAX_OBJECTIVES,
  MIN_OBJECTIVES,
  objectiveStateRank,
  objectiveStateValue,
  parentMetrics,
  quoteMatchesMessage,
  reachesTopic,
  validateObjectiveDrafts,
} from './scoring.js'

describe('learn scoring', () => {
  it('computes leaf scores as round(mean(value) * 100) over untested, limited, and proficient', () => {
    expect(LEARN_OBJECTIVE_STATES).toEqual(['untested', 'limited', 'proficient'])
    expect(objectiveStateValue('untested')).toBe(0)
    expect(objectiveStateValue('limited')).toBe(0.5)
    expect(objectiveStateValue('proficient')).toBe(1)
    expect(objectiveStateRank('untested')).toBe(0)
    expect(objectiveStateRank('limited')).toBe(1)
    expect(objectiveStateRank('proficient')).toBe(2)

    expect(leafScore([])).toBe(0)
    expect(leafScore(['untested', 'untested', 'untested'])).toBe(0)
    expect(leafScore(['limited', 'limited', 'limited'])).toBe(50)
    expect(leafScore(['proficient', 'proficient', 'proficient'])).toBe(100)
    expect(leafScore(['untested', 'limited', 'proficient'])).toBe(50)
    expect(leafScore(['proficient', 'untested', 'untested'])).toBe(33)
    expect(leafScore(['proficient', 'limited', 'untested', 'proficient'])).toBe(63)
  })

  it('computes parent breadth and depth over started descendant leaves', () => {
    expect(parentMetrics([])).toEqual({ breadth: 0, depth: 0 })
    expect(parentMetrics([0, 0, 0, 0])).toEqual({ breadth: 0, depth: 0 })
    expect(parentMetrics([60, 0, 0, 0])).toEqual({ breadth: 25, depth: 60 })
    expect(parentMetrics([50, 90, 0])).toEqual({ breadth: 67, depth: 70 })
    expect(parentMetrics([100, 80, 60])).toEqual({ breadth: 100, depth: 80 })
  })

  it('collects unique descendant leaves across diamond multi-parent graphs and checks topic reachability', () => {
    const subtopicsByParent = new Map<string, readonly string[]>([
      ['area', ['branch-a', 'branch-b']],
      ['branch-a', ['shared-leaf', 'leaf-a']],
      ['branch-b', ['shared-leaf', 'leaf-b']],
    ])
    const leafScores = new Map<string, number>([
      ['shared-leaf', 90],
      ['leaf-a', 30],
      ['leaf-b', 0],
    ])
    const scores = descendantLeafScores('area', subtopicsByParent, leafScores)
    expect(scores).toEqual([90, 30, 0])
    expect(parentMetrics(scores)).toEqual({ breadth: 67, depth: 60 })
    expect(reachesTopic(subtopicsByParent, 'area', 'shared-leaf')).toBe(true)
    expect(reachesTopic(subtopicsByParent, 'branch-a', 'leaf-b')).toBe(false)
  })

  it('validates 3 to 8 single-line unique objective drafts and objective states', () => {
    expect(MIN_OBJECTIVES).toBe(3)
    expect(MAX_OBJECTIVES).toBe(8)
    expect(isObjectiveState('untested')).toBe(true)
    expect(isObjectiveState('limited')).toBe(true)
    expect(isObjectiveState('proficient')).toBe(true)
    expect(isObjectiveState('other')).toBe(false)

    expect(() =>
      validateObjectiveDrafts([
        { label: 'One', passBar: 'Pass 1' },
        { label: 'Two', passBar: 'Pass 2' },
      ]),
    ).toThrow('between 3 and 8')

    expect(() =>
      validateObjectiveDrafts(Array.from({ length: 9 }, (_, index) => ({ label: `Obj ${index}`, passBar: `Bar ${index}` }))),
    ).toThrow('between 3 and 8')

    expect(() =>
      validateObjectiveDrafts([
        { label: '  ', passBar: 'Pass 1' },
        { label: 'Two', passBar: 'Pass 2' },
        { label: 'Three', passBar: 'Pass 3' },
      ]),
    ).toThrow('label cannot be empty')

    expect(() =>
      validateObjectiveDrafts([
        { label: 'One', passBar: 'Line 1\nLine 2' },
        { label: 'Two', passBar: 'Pass 2' },
        { label: 'Three', passBar: 'Pass 3' },
      ]),
    ).toThrow('single line')

    expect(() =>
      validateObjectiveDrafts([
        { label: 'Borrow checker', passBar: 'Pass 1' },
        { label: '  borrow   CHECKER ', passBar: 'Pass 2' },
        { label: 'Lifetimes', passBar: 'Pass 3' },
      ]),
    ).toThrow('Duplicate objective label')
  })

  it('matches quotes against user messages case- and whitespace-insensitively', () => {
    expect(quoteMatchesMessage('', 'Some user message')).toBe(false)
    expect(quoteMatchesMessage('a generator yields one item', 'Because   A Generator\nYields One Item at a time.')).toBe(true)
    expect(quoteMatchesMessage("Bayes' prior", 'We must weight by Bayes\u2019 prior first.')).toBe(true)
    expect(quoteMatchesMessage('not in the message', 'Something completely different')).toBe(false)
  })

  it('enforces every objective update rule and returns tutor-friendly errors', () => {
    expect(
      checkObjectiveUpdate({
        previousState: 'untested',
        nextState: 'limited',
        quote: 'yields values lazily',
        rationale: 'Explained lazy yielding with a hint.',
        userMessage: 'It yields values lazily one by one.',
        isLeaf: false,
      }),
    ).toEqual({
      ok: false,
      error: 'Only leaf topics have objectives; parent topics derive breadth and depth from descendant leaves.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 'untested',
        nextState: 'limited',
        quote: 'yields values lazily',
        rationale: '   ',
        userMessage: 'It yields values lazily.',
      }),
    ).toEqual({
      ok: false,
      error: 'A rationale is required for every objective update.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 'untested',
        nextState: 'limited',
        quote: 'hallucinated quote',
        rationale: 'User got it right.',
        userMessage: 'I am not sure how this works.',
      }),
    ).toEqual({
      ok: false,
      error: "The evidence quote must appear in the learner's current message (case and whitespace insensitive).",
    })

    expect(
      checkObjectiveUpdate({
        previousState: 'untested',
        nextState: 'proficient',
        quote: 'ownership transfers on move',
        rationale: 'Explained move semantics.',
        userMessage: 'In Rust, ownership transfers on move unless Copy is implemented.',
      }),
    ).toEqual({
      ok: false,
      error:
        'An objective can advance by at most 1 state per turn (attempted untested to proficient); pass quickCheck=true during a prerequisite quick check to jump straight to proficient.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 'untested',
        nextState: 'proficient',
        quote: 'ownership transfers on move',
        rationale: 'Passed prerequisite quick check.',
        userMessage: 'In Rust, ownership transfers on move unless Copy is implemented, and I am sure.',
        quickCheck: true,
      }),
    ).toEqual({ ok: true })

    expect(
      checkObjectiveUpdate({
        previousState: 'limited',
        nextState: 'proficient',
        quote: 'ownership transfers on move',
        rationale: 'Second increase in same turn.',
        userMessage: 'In Rust, ownership transfers on move.',
        alreadyUpdatedInTurn: true,
      }),
    ).toEqual({
      ok: false,
      error: 'Each objective can be raised at most once per turn.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 'limited',
        nextState: 'proficient',
        quote: 'ownership transfers on move',
        rationale: 'Demonstrated full understanding without time gate.',
        userMessage: 'Ownership transfers on move.',
      }),
    ).toEqual({ ok: true })

    expect(
      checkObjectiveUpdate({
        previousState: 'proficient',
        nextState: 'limited',
        quote: '',
        rationale: 'Failed review recall.',
        userMessage: 'Can you give me a hint?',
        alreadyUpdatedInTurn: true,
      }),
    ).toEqual({ ok: true })
  })
})
