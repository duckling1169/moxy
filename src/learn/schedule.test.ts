import { describe, expect, it } from 'vitest'

import { isObjectiveDue, REVIEW_DAYS, scheduleObjectiveReview, topicReviewSummary } from './schedule.js'

describe('learn schedule', () => {
  const day0 = '2026-11-22T12:00:00.000Z'
  const day1 = '2026-11-23T12:00:00.000Z'
  const day4 = '2026-11-26T12:00:00.000Z'
  const day11 = '2026-12-03T12:00:00.000Z'
  const day25 = '2026-12-17T12:00:00.000Z'

  it('sets lastTestedAt and keeps limited or untested objectives not due', () => {
    expect(REVIEW_DAYS).toEqual([1, 3, 7, 14, 30])
    const limited = scheduleObjectiveReview({
      lastTestedAt: null,
      nextReviewAt: null,
      reviewStreak: 0,
      previousState: 'untested',
      state: 'limited',
      now: day0,
    })
    expect(limited).toEqual({
      lastTestedAt: day0,
      nextReviewAt: null,
      reviewStreak: 0,
    })
    expect(isObjectiveDue({ state: 'limited', nextReviewAt: limited.nextReviewAt }, day1)).toBe(false)
    expect(isObjectiveDue({ state: 'untested', nextReviewAt: day0 }, day1)).toBe(false)
  })

  it('schedules a proficient objective at lastTestedAt + 1, 3, 7, 14, 30 days across consecutive passed reviews with a same-sitting guard', () => {
    const initial = scheduleObjectiveReview({
      lastTestedAt: null,
      nextReviewAt: null,
      reviewStreak: 0,
      previousState: 'limited',
      state: 'proficient',
      now: day0,
    })
    expect(initial).toEqual({
      lastTestedAt: day0,
      nextReviewAt: day1,
      reviewStreak: 0,
    })
    expect(isObjectiveDue({ state: 'proficient', nextReviewAt: initial.nextReviewAt }, day0)).toBe(false)
    expect(isObjectiveDue({ state: 'proficient', nextReviewAt: initial.nextReviewAt }, day1)).toBe(true)

    const sameEvening = scheduleObjectiveReview({
      ...initial,
      previousState: 'proficient',
      state: 'proficient',
      now: '2026-11-22T14:00:00.000Z',
    })
    expect(sameEvening).toEqual({
      lastTestedAt: '2026-11-22T14:00:00.000Z',
      nextReviewAt: '2026-11-23T14:00:00.000Z',
      reviewStreak: 0,
    })

    const pass1 = scheduleObjectiveReview({
      ...initial,
      previousState: 'proficient',
      state: 'proficient',
      now: day1,
    })
    expect(pass1).toEqual({
      lastTestedAt: day1,
      nextReviewAt: day4,
      reviewStreak: 1,
    })

    const pass2 = scheduleObjectiveReview({
      ...pass1,
      previousState: 'proficient',
      state: 'proficient',
      now: day4,
    })
    expect(pass2).toEqual({
      lastTestedAt: day4,
      nextReviewAt: day11,
      reviewStreak: 2,
    })

    const pass3 = scheduleObjectiveReview({
      ...pass2,
      previousState: 'proficient',
      state: 'proficient',
      now: day11,
    })
    expect(pass3).toEqual({
      lastTestedAt: day11,
      nextReviewAt: day25,
      reviewStreak: 3,
    })

    const pass4 = scheduleObjectiveReview({
      ...pass3,
      previousState: 'proficient',
      state: 'proficient',
      now: day25,
    })
    expect(pass4).toEqual({
      lastTestedAt: day25,
      nextReviewAt: '2027-01-16T12:00:00.000Z',
      reviewStreak: 4,
    })
  })

  it('drops to limited and resets the streak on a failed review, and marks a topic due if any proficient objective is due', () => {
    const failed = scheduleObjectiveReview({
      lastTestedAt: day4,
      nextReviewAt: day11,
      reviewStreak: 2,
      previousState: 'proficient',
      state: 'limited',
      now: day11,
    })
    expect(failed).toEqual({
      lastTestedAt: day11,
      nextReviewAt: null,
      reviewStreak: 0,
    })

    expect(
      topicReviewSummary(
        [
          { state: 'untested', nextReviewAt: null },
          { state: 'limited', nextReviewAt: null },
          { state: 'proficient', nextReviewAt: day4 },
          { state: 'proficient', nextReviewAt: day1 },
        ],
        day1,
      ),
    ).toEqual({
      due: true,
      nextReviewAt: day1,
    })

    expect(
      topicReviewSummary(
        [
          { state: 'untested', nextReviewAt: null },
          { state: 'limited', nextReviewAt: null },
        ],
        day1,
      ),
    ).toEqual({
      due: false,
      nextReviewAt: null,
    })
  })
})
