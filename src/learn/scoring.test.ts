import { describe, expect, it } from 'vitest'

import {
  checkObjectiveUpdate,
  descendantLeafScores,
  isObjectiveState,
  leafScore,
  MAX_OBJECTIVES,
  MIN_OBJECTIVES,
  parentMetrics,
  quoteMatchesMessage,
  reachesNode,
  RETENTION_GATE_MS,
  validateObjectiveDrafts,
} from './scoring.js'

describe('learn scoring', () => {
  it('computes leaf scores as round(mean(state / 3) * 100)', () => {
    expect(leafScore([])).toBe(0)
    expect(leafScore([0, 0, 0])).toBe(0)
    expect(leafScore([1, 1, 1])).toBe(33)
    expect(leafScore([2, 2, 2])).toBe(67)
    expect(leafScore([3, 3, 3])).toBe(100)
    expect(leafScore([0, 1, 2, 3])).toBe(50)
    expect(leafScore([3, 2, 1])).toBe(67)
  })

  it('computes parent coverage and strength over started descendant leaves', () => {
    expect(parentMetrics([])).toEqual({ coverage: 0, strength: 0 })
    expect(parentMetrics([0, 0, 0, 0])).toEqual({ coverage: 0, strength: 0 })
    expect(parentMetrics([60, 0, 0, 0])).toEqual({ coverage: 25, strength: 60 })
    expect(parentMetrics([50, 90, 0])).toEqual({ coverage: 67, strength: 70 })
    expect(parentMetrics([100, 80, 60])).toEqual({ coverage: 100, strength: 80 })
  })

  it('collects unique descendant leaves across diamond multi-parent graphs and checks reachability', () => {
    const childrenByParent = new Map<string, readonly string[]>([
      ['root', ['branch-a', 'branch-b']],
      ['branch-a', ['shared-leaf', 'leaf-a']],
      ['branch-b', ['shared-leaf', 'leaf-b']],
    ])
    const leafScores = new Map<string, number>([
      ['shared-leaf', 90],
      ['leaf-a', 30],
      ['leaf-b', 0],
    ])
    const scores = descendantLeafScores('root', childrenByParent, leafScores)
    expect(scores).toEqual([90, 30, 0])
    expect(parentMetrics(scores)).toEqual({ coverage: 67, strength: 60 })
    expect(reachesNode(childrenByParent, 'root', 'shared-leaf')).toBe(true)
    expect(reachesNode(childrenByParent, 'branch-a', 'leaf-b')).toBe(false)
  })

  it('validates 3 to 8 single-line unique objective drafts and objective states', () => {
    expect(MIN_OBJECTIVES).toBe(3)
    expect(MAX_OBJECTIVES).toBe(8)
    expect(isObjectiveState(0)).toBe(true)
    expect(isObjectiveState(3)).toBe(true)
    expect(isObjectiveState(4)).toBe(false)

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
    const t0 = '2026-11-22T00:00:00.000Z'
    const t23h = new Date(Date.parse(t0) + RETENTION_GATE_MS - 1000).toISOString()
    const t24h = new Date(Date.parse(t0) + RETENTION_GATE_MS).toISOString()

    expect(
      checkObjectiveUpdate({
        previousState: 0,
        nextState: 1,
        quote: 'yields values lazily',
        rationale: 'Explained lazy yielding with a hint.',
        userMessage: 'It yields values lazily one by one.',
        unaidedAt: null,
        now: t0,
        isLeaf: false,
      }),
    ).toEqual({
      ok: false,
      error: 'Only leaf topics have objectives; parent topics derive coverage and strength from descendant leaves.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 0,
        nextState: 1,
        quote: 'yields values lazily',
        rationale: '   ',
        userMessage: 'It yields values lazily.',
        unaidedAt: null,
        now: t0,
      }),
    ).toEqual({
      ok: false,
      error: 'A rationale is required for every objective update.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 0,
        nextState: 1,
        quote: 'hallucinated quote',
        rationale: 'User got it right.',
        userMessage: 'I am not sure how this works.',
        unaidedAt: null,
        now: t0,
      }),
    ).toEqual({
      ok: false,
      error: "The evidence quote must appear in the learner's current message (case and whitespace insensitive).",
    })

    expect(
      checkObjectiveUpdate({
        previousState: 0,
        nextState: 2,
        quote: 'ownership transfers on move',
        rationale: 'Explained move semantics unaided.',
        userMessage: 'In Rust, ownership transfers on move unless Copy is implemented.',
        unaidedAt: null,
        now: t0,
      }),
    ).toEqual({
      ok: false,
      error:
        'An objective can advance by at most 1 state per turn (attempted 0 to 2); pass placement=true during prerequisite diagnosis to jump to state 2.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 0,
        nextState: 2,
        quote: 'ownership transfers on move',
        rationale: 'Passed prerequisite placement check unaided.',
        userMessage: 'In Rust, ownership transfers on move unless Copy is implemented.',
        unaidedAt: null,
        now: t0,
        placement: true,
      }),
    ).toEqual({
      ok: true,
      unaidedAt: t0,
    })

    expect(
      checkObjectiveUpdate({
        previousState: 0,
        nextState: 3,
        quote: 'ownership transfers on move',
        rationale: 'Tried to jump straight to retained during placement.',
        userMessage: 'In Rust, ownership transfers on move.',
        unaidedAt: null,
        now: t0,
        placement: true,
      }),
    ).toEqual({
      ok: false,
      error:
        'Placement checks can advance an objective to at most state 2 (unaided); state 3 (retained) requires delayed recall after 24 hours.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 1,
        nextState: 2,
        quote: 'ownership transfers on move',
        rationale: 'Second increase in same turn.',
        userMessage: 'In Rust, ownership transfers on move.',
        unaidedAt: null,
        now: t0,
        alreadyUpdatedInTurn: true,
      }),
    ).toEqual({
      ok: false,
      error: 'Each objective can be raised at most once per turn.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 2,
        nextState: 3,
        quote: 'ownership transfers on move',
        rationale: 'Recalled after only 23 hours.',
        userMessage: 'Ownership transfers on move.',
        unaidedAt: t0,
        now: t23h,
      }),
    ).toEqual({
      ok: false,
      error: 'State 3 (retained) requires the objective to have reached state 2 (unaided) at least 24 hours earlier on the server clock.',
    })

    expect(
      checkObjectiveUpdate({
        previousState: 2,
        nextState: 3,
        quote: 'ownership transfers on move',
        rationale: 'Cold recall after 24 hours.',
        userMessage: 'Ownership transfers on move.',
        unaidedAt: t0,
        now: t24h,
      }),
    ).toEqual({
      ok: true,
      unaidedAt: t0,
    })

    expect(
      checkObjectiveUpdate({
        previousState: 3,
        nextState: 1,
        quote: '',
        rationale: 'Needed a hint during review.',
        userMessage: 'Can you give me a hint?',
        unaidedAt: t0,
        now: t24h,
        alreadyUpdatedInTurn: true,
      }),
    ).toEqual({
      ok: true,
      unaidedAt: null,
    })
  })
})
