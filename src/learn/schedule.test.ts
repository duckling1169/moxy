import { describe, expect, it } from 'vitest'

import { isTopicDue, RETENTION_DAYS, scheduleObjectiveReview } from './schedule.js'

describe('learn schedule', () => {
  const day0 = '2026-11-22T12:00:00.000Z'
  const day1 = '2026-11-23T12:00:00.000Z'
  const day4 = '2026-11-26T12:00:00.000Z'
  const day11 = '2026-12-03T12:00:00.000Z'
  const day25 = '2026-12-17T12:00:00.000Z'

  it('leaves schedule untouched when moving from 0 to 1 (with help)', () => {
    expect(RETENTION_DAYS).toEqual([3, 7, 14, 30])
    const result = scheduleObjectiveReview({
      reviewStreak: 0,
      lastReviewedAt: null,
      nextReviewAt: null,
      previousState: 0,
      state: 1,
      now: day0,
    })
    expect(result).toEqual({
      reviewStreak: 0,
      lastReviewedAt: null,
      nextReviewAt: null,
    })
    expect(isTopicDue(result.nextReviewAt, day0)).toBe(false)
  })

  it('schedules a 1-day review when reaching state 2 (unaided)', () => {
    const result = scheduleObjectiveReview({
      reviewStreak: 0,
      lastReviewedAt: null,
      nextReviewAt: null,
      previousState: 1,
      state: 2,
      now: day0,
    })
    expect(result).toEqual({
      reviewStreak: 0,
      lastReviewedAt: day0,
      nextReviewAt: day1,
    })
    expect(isTopicDue(result.nextReviewAt, day0)).toBe(false)
    expect(isTopicDue(result.nextReviewAt, day1)).toBe(true)
  })

  it('advances through 3, 7, 14, 30 days on state 3 (retained) and guards against same-day streak inflation', () => {
    const first = scheduleObjectiveReview({
      reviewStreak: 0,
      lastReviewedAt: day0,
      nextReviewAt: day1,
      previousState: 2,
      state: 3,
      now: day1,
    })
    expect(first).toEqual({
      reviewStreak: 1,
      lastReviewedAt: day1,
      nextReviewAt: day4,
    })

    const sameSitting = scheduleObjectiveReview({
      ...first,
      previousState: 2,
      state: 3,
      now: '2026-11-23T12:05:00.000Z',
    })
    expect(sameSitting.reviewStreak).toBe(1)

    const second = scheduleObjectiveReview({
      ...first,
      previousState: 2,
      state: 3,
      now: day4,
    })
    expect(second).toEqual({
      reviewStreak: 2,
      lastReviewedAt: day4,
      nextReviewAt: day11,
    })

    const third = scheduleObjectiveReview({
      ...second,
      previousState: 3,
      state: 3,
      now: day11,
    })
    expect(third).toEqual({
      reviewStreak: 3,
      lastReviewedAt: day11,
      nextReviewAt: day25,
    })

    const fourth = scheduleObjectiveReview({
      ...third,
      previousState: 3,
      state: 3,
      now: day25,
    })
    expect(fourth).toEqual({
      reviewStreak: 4,
      lastReviewedAt: day25,
      nextReviewAt: '2027-01-16T12:00:00.000Z',
    })
  })

  it('resets streak to 0 and schedules due in 1 day on any state drop', () => {
    const dropped = scheduleObjectiveReview({
      reviewStreak: 3,
      lastReviewedAt: day11,
      nextReviewAt: day25,
      previousState: 3,
      state: 1,
      now: day11,
    })
    expect(dropped).toEqual({
      reviewStreak: 0,
      lastReviewedAt: day11,
      nextReviewAt: '2026-12-04T12:00:00.000Z',
    })
  })
})
