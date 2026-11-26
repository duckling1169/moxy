import { describe, expect, it } from 'vitest'

import { branchParts } from './format'

describe('branchParts', () => {
  it('keeps short branches intact in the tail', () => {
    expect(branchParts('main')).toEqual({ head: '', tail: 'main' })
    expect(branchParts('moxy/short-1234')).toEqual({ head: '', tail: 'moxy/short-1234' })
  })

  it('splits long branches at the trailing identifier separator', () => {
    expect(branchParts('moxy/agy-phone-task-worker-screens-4c3b5c4a')).toEqual({
      head: 'moxy/agy-phone-task-worker-screens',
      tail: '-4c3b5c4a',
    })
    expect(branchParts('worktree-bankroll-daily-lab-1203fee9')).toEqual({
      head: 'worktree-bankroll-daily-lab',
      tail: '-1203fee9',
    })
  })

  it('falls back to a fixed tail when no separator sits near the end', () => {
    expect(branchParts('feature_without_recent_separator_9988776655')).toEqual({
      head: 'feature_without_recent_separator_',
      tail: '9988776655',
    })
  })
})
