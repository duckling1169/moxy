import type { LearnObjectiveState } from '../contracts/learn.js'

export const REVIEW_DAYS = [1, 3, 7, 14, 30] as const
const DAY_MS = 24 * 60 * 60 * 1000

export type ObjectiveReviewState = {
  lastTestedAt: string | null
  nextReviewAt: string | null
  reviewStreak: number
}

export type ObjectiveReviewInput = ObjectiveReviewState & {
  previousState: LearnObjectiveState
  state: LearnObjectiveState
  now: string
}

export type ObjectiveScheduleSnapshot = {
  state: LearnObjectiveState
  nextReviewAt: string | null
}

export function isObjectiveDue(objective: ObjectiveScheduleSnapshot, nowIso: string): boolean {
  if (objective.state !== 'proficient' || !objective.nextReviewAt) return false
  return Date.parse(objective.nextReviewAt) <= Date.parse(nowIso)
}

export function topicReviewSummary(
  objectives: readonly ObjectiveScheduleSnapshot[],
  nowIso: string,
): { due: boolean; nextReviewAt: string | null } {
  let due = false
  let earliest: string | null = null
  for (const objective of objectives) {
    if (objective.state !== 'proficient' || !objective.nextReviewAt) continue
    if (isObjectiveDue(objective, nowIso)) due = true
    if (earliest === null || Date.parse(objective.nextReviewAt) < Date.parse(earliest)) {
      earliest = objective.nextReviewAt
    }
  }
  return { due, nextReviewAt: earliest }
}

export function scheduleObjectiveReview(input: ObjectiveReviewInput): ObjectiveReviewState {
  if (input.state !== 'proficient') {
    return {
      lastTestedAt: input.now,
      nextReviewAt: null,
      reviewStreak: 0,
    }
  }
  if (input.previousState !== 'proficient') {
    return {
      lastTestedAt: input.now,
      nextReviewAt: addDays(input.now, REVIEW_DAYS[0]),
      reviewStreak: 0,
    }
  }
  const passedAfterSitting =
    isObjectiveDue({ state: input.previousState, nextReviewAt: input.nextReviewAt }, input.now) ||
    (input.lastTestedAt !== null && Date.parse(input.now) - Date.parse(input.lastTestedAt) >= DAY_MS)
  const reviewStreak = passedAfterSitting ? input.reviewStreak + 1 : input.reviewStreak
  const days = REVIEW_DAYS[Math.min(reviewStreak, REVIEW_DAYS.length - 1)] ?? 1
  return {
    lastTestedAt: input.now,
    nextReviewAt: addDays(input.now, days),
    reviewStreak,
  }
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString()
}
