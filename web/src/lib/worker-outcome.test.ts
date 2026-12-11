import { describe, expect, it } from 'vitest'

import type { Merge } from '@contracts/api'
import { workerOutcome } from './worker-outcome'
import type { OutcomeInput } from './worker-outcome'

const repo = { root: '/r', branch: 'moxy/x', base: 'main', baseCommit: 'abc' }

function merge(patch: Partial<Merge>): Merge {
  return {
    id: 1,
    taskId: 't',
    workerId: 'w',
    repoRoot: '/r',
    branch: 'moxy/x',
    status: 'completed',
    revision: '5e56498d3a1',
    error: null,
    startedAt: 'a',
    endedAt: 'b',
    ...patch,
  }
}

function outcome(patch: Partial<OutcomeInput> & { status?: OutcomeInput['worker']['status'] }): string | null {
  const { status = 'completed', ...rest } = patch
  return workerOutcome({ worker: { id: 'w', status, repo }, turnCount: 1, merges: [], step: null, failure: null, ...rest })
}

describe('workerOutcome', () => {
  it('names the merge and counts the extra turns', () => {
    expect(outcome({ merges: [merge({})] })).toBe('Merged as 5e56498')
    expect(outcome({ merges: [merge({})], turnCount: 2 })).toBe('Merged as 5e56498 after 1 more turn')
    expect(outcome({ merges: [merge({})], turnCount: 4 })).toBe('Merged as 5e56498 after 3 more turns')
  })

  it('uses the latest completed merge of this worker only', () => {
    const merges = [merge({ id: 1, revision: 'aaaaaaaa1' }), merge({ id: 2, revision: 'bbbbbbbb2' }), merge({ id: 3, workerId: 'other' })]
    expect(outcome({ merges: [...merges, merge({ id: 4, status: 'failed', revision: null })] })).toBe('Merged as bbbbbbb')
  })

  it('says a finished repo worker is not merged, and says nothing for a plain folder', () => {
    expect(outcome({})).toBe('Not merged')
    expect(
      workerOutcome({ worker: { id: 'w', status: 'completed', repo: null }, turnCount: 1, merges: [], step: null, failure: null }),
    ).toBeNull()
  })

  it('gives the first line of a failure and says Stopped for a cancelled worker', () => {
    expect(outcome({ status: 'failed', failure: '\ntsc: bad type\nmore' })).toBe('Failed: tsc: bad type')
    expect(outcome({ status: 'failed', failure: 'x'.repeat(200) })?.length).toBe('Failed: '.length + 90)
    expect(outcome({ status: 'failed' })).toBe('Failed')
    expect(outcome({ status: 'cancelled' })).toBe('Stopped')
  })

  it('shows what a running worker is doing, or nothing', () => {
    expect(outcome({ status: 'in_progress', step: { text: 'Run the tests', at: 'now' } })).toBe('Now: Run the tests')
    expect(outcome({ status: 'in_progress' })).toBeNull()
  })
})
