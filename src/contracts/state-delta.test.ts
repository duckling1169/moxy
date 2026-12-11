import { describe, expect, it } from 'vitest'

import type { Message, Snapshot, StateDelta, Task, Worker } from './api.js'
import type { LearnTopic } from './learn.js'
import { applyStateDelta, mergeConversation, mergeTasks, mergeWorkers, messageKey } from './state-delta.js'

const AT1 = '2026-11-20T12:00:00.000Z'
const AT2 = '2026-11-20T12:01:00.000Z'
const AT3 = '2026-11-20T12:02:00.000Z'

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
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
    createdAt: AT1,
    updatedAt: AT1,
    ...overrides,
  }
}

function makeWorker(id: string, overrides: Partial<Worker> = {}): Worker {
  return {
    id,
    taskId: null,
    title: `Worker ${id}`,
    why: 'Why',
    engine: 'codex',
    model: null,
    effort: null,
    folder: '/repo',
    cwd: '/repo',
    repo: null,
    nativeSessionId: null,
    createdAt: AT1,
    status: 'in_progress',
    turnCount: 1,
    turnStartedAt: AT1,
    ...overrides,
  }
}

function makeTopic(id: string, title = `Topic ${id}`): LearnTopic {
  return {
    id,
    title,
    tags: [],
    selfAssessed: false,
    notes: '',
    parents: [],
    subtopics: [],
    related: [],
    prerequisites: [],
    score: null,
    breadth: null,
    depth: null,
    due: false,
    nextReviewAt: null,
    running: false,
    lastChatAt: null,
    createdAt: AT1,
    updatedAt: AT1,
  }
}

function baseSnapshot(): Snapshot {
  return {
    revision: 5,
    login: 'user@example.com',
    host: 'moxy-host',
    orchestrator: { engine: 'claude', model: null, effort: null },
    settings: { limitsRefreshMinutes: 5 },
    limits: [],
    conversation: [
      { role: 'user', inboxId: 10, source: 'user:10', text: 'hello', at: AT1, orchestratorTurnId: 2 },
      {
        role: 'orchestrator',
        turn: {
          id: 2,
          engine: 'claude',
          model: null,
          effort: null,
          status: 'in_progress',
          output: null,
          error: null,
          startedAt: AT2,
          endedAt: null,
          retried: false,
          recovery: null,
        },
      },
    ],
    conversationCursor: `${AT1}|user|10`,
    tasks: [makeTask('t1', { updatedAt: AT1 })],
    completedTaskCount: 3,
    droppedTaskCount: 0,
    workers: [makeWorker('w1', { createdAt: AT1 })],
    standaloneWorkerCount: 2,
    learnTopics: [makeTopic('science', 'Science')],
    learnHomeRunning: false,
  }
}

describe('applyStateDelta', () => {
  it('detects stale revisions and revision gaps', () => {
    const snap = baseSnapshot()
    expect(applyStateDelta(snap, { prevRevision: 4, revision: 5 })).toEqual({ status: 'stale' })
    expect(applyStateDelta(snap, { prevRevision: 3, revision: 4 })).toEqual({ status: 'stale' })
    expect(applyStateDelta(snap, { prevRevision: 6, revision: 7 })).toEqual({ status: 'gap' })
  })

  it('applies message, task, worker, topic, and small-field updates while preserving unchanged references', () => {
    const snap = baseSnapshot()
    const delta: StateDelta = {
      prevRevision: 5,
      revision: 6,
      orchestrator: { engine: 'codex', model: 'gpt-5', effort: 'high' },
      settings: { limitsRefreshMinutes: 15 },
      learnHomeRunning: true,
      completedTaskCount: 4,
      standaloneWorkerCount: 3,
      messages: [
        {
          role: 'orchestrator',
          turn: {
            id: 2,
            engine: 'claude',
            model: null,
            effort: null,
            status: 'completed',
            output: 'Done!',
            error: null,
            startedAt: AT2,
            endedAt: AT3,
            retried: false,
            recovery: null,
          },
        },
      ],
      tasks: [makeTask('t2', { updatedAt: AT3 }), makeTask('t1', { status: 'completed', updatedAt: AT2 })],
      workers: [makeWorker('w2', { createdAt: AT3 })],
      learnTopics: [makeTopic('math', 'Math')],
    }

    const result = applyStateDelta(snap, delta)
    expect(result.status).toBe('applied')
    if (result.status !== 'applied') return

    expect(result.snapshot.revision).toBe(6)
    expect(result.snapshot.conversationCursor).toBe(snap.conversationCursor)
    expect(result.snapshot.orchestrator).toEqual({ engine: 'codex', model: 'gpt-5', effort: 'high' })
    expect(result.snapshot.settings).toEqual({ limitsRefreshMinutes: 15 })
    expect(result.snapshot.learnHomeRunning).toBe(true)
    expect(result.snapshot.completedTaskCount).toBe(4)
    expect(result.snapshot.standaloneWorkerCount).toBe(3)
    expect(result.snapshot.limits).toBe(snap.limits)
    expect(result.snapshot.conversation).toHaveLength(2)
    expect(result.snapshot.conversation[1]).toMatchObject({ role: 'orchestrator', turn: { id: 2, status: 'completed', output: 'Done!' } })
    expect(result.snapshot.tasks.map(t => t.id)).toEqual(['t2', 't1'])
    expect(result.snapshot.workers.map(w => w.id)).toEqual(['w2', 'w1'])
    expect(result.snapshot.learnTopics.map(t => t.id)).toEqual(['science', 'math'])
  })

  it('handles removals and keeps unchanged collection references intact', () => {
    const snap = baseSnapshot()
    const userMsg = snap.conversation[0] as Message
    const result = applyStateDelta(snap, {
      prevRevision: 5,
      revision: 6,
      removedMessages: [messageKey(userMsg)],
      removedLearnTopics: ['science'],
    })
    expect(result.status).toBe('applied')
    if (result.status !== 'applied') return

    expect(result.snapshot.conversation).toHaveLength(1)
    expect(result.snapshot.learnTopics).toEqual([])
    expect(result.snapshot.tasks).toBe(snap.tasks)
    expect(result.snapshot.workers).toBe(snap.workers)
  })

  it('merges paged conversation, tasks, and workers without duplicates', () => {
    const older: Message[] = [
      { role: 'user', inboxId: 5, source: 'user:5', text: 'earlier', at: '2026-11-20T11:00:00.000Z', orchestratorTurnId: null },
    ]
    const snap = baseSnapshot()
    const mergedConv = mergeConversation(snap.conversation, [...older, snap.conversation[0] as Message])
    expect(mergedConv.map(messageKey)).toEqual(['u:5', 'u:10', 'o:2'])

    const mergedTasks = mergeTasks(snap.tasks, [
      makeTask('t1', { updatedAt: AT2 }),
      makeTask('t0', { updatedAt: '2026-11-20T11:00:00.000Z' }),
    ])
    expect(mergedTasks.map(t => t.id)).toEqual(['t1', 't0'])

    const mergedWorkers = mergeWorkers(snap.workers, [
      makeWorker('w1', { status: 'completed' }),
      makeWorker('w0', { createdAt: '2026-11-20T11:00:00.000Z' }),
    ])
    expect(mergedWorkers.map(w => w.id)).toEqual(['w1', 'w0'])
    expect(mergedWorkers[0]?.status).toBe('completed')
  })
})
