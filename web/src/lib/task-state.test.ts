import { describe, expect, it } from 'vitest'

import type { Merge, Task, Worker } from '@contracts/api'
import { taskBadges, timeline } from './task-state'

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 26, 12, minutes)).toISOString()

function worker(id: string, patch: Partial<Worker> = {}): Worker {
  return {
    id,
    taskId: 't',
    title: id,
    why: '',
    engine: 'codex',
    model: null,
    effort: null,
    folder: '',
    cwd: '',
    repo: null,
    nativeSessionId: null,
    createdAt: at(0),
    status: 'completed',
    turnCount: 1,
    turnStartedAt: at(0),
    ...patch,
  }
}

function merge(workerId: string, minutes: number): Merge {
  return {
    id: minutes,
    taskId: 't',
    workerId,
    repoRoot: '',
    branch: '',
    status: 'completed',
    revision: 'abc',
    error: null,
    startedAt: at(minutes),
    endedAt: at(minutes),
  }
}

const task = (patch: Partial<Task> = {}): Task => ({
  id: 't',
  title: 't',
  repoRoot: null,
  plan: '',
  notes: '',
  testing: '',
  status: 'in_progress',
  revision: null,
  howToTry: null,
  statusReason: null,
  replacedBy: null,
  waitingOn: null,
  createdAt: at(0),
  updatedAt: at(0),
  ...patch,
})

describe('timeline', () => {
  it('sorts by last activity, counting merges, with running workers first', () => {
    const workers = [
      worker('old', { turnStartedAt: at(1), endedAt: at(2) }),
      worker('merged', { turnStartedAt: at(3), endedAt: at(4) }),
      worker('running', { status: 'in_progress', turnStartedAt: at(0) }),
    ]
    const entries = timeline(workers, [merge('old', 30), merge('old', 31)])
    expect(entries.map(entry => entry.worker.id)).toEqual(['running', 'old', 'merged'])
    expect(entries[1]?.merges.map(item => item.id)).toEqual([31, 30])
  })
})

describe('taskBadges', () => {
  it('derives badges from the newest worker', () => {
    const failed = [worker('a', { endedAt: at(1) }), worker('b', { status: 'failed', endedAt: at(5) })]
    expect(taskBadges(task(), failed)).toEqual(['failed'])
    expect(taskBadges(task({ waitingOn: 'Your OK' }), failed)).toEqual(['needsYou', 'failed'])
    expect(taskBadges(task(), [worker('c', { status: 'failed', limited: true, endedAt: at(5) })])).toEqual(['paused'])
    expect(taskBadges(task(), [worker('d', { status: 'in_progress' })])).toEqual(['working'])
  })

  it('shows no badges unless the task is active', () => {
    expect(taskBadges(task({ status: 'dropped', waitingOn: 'Your OK' }), [worker('a', { status: 'failed' })])).toEqual([])
  })
})
