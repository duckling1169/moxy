import { describe, expect, it, vi } from 'vitest'

import type { Snapshot, StateDelta } from '../../../src/contracts/api'
import { LiveStateStore } from './live-state-store'
import type { EventStreamLike, LiveTransport } from './live-state-store'

const AT1 = '2026-11-20T12:00:00.000Z'
const AT2 = '2026-11-20T12:01:00.000Z'

class FakeEventStream implements EventStreamLike {
  private readonly handlers = new Map<string, ((event: MessageEvent<string>) => void)[]>()
  closed = false

  get readyState(): number {
    return this.closed ? 2 : 0
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), listener])
  }

  emit(type: string, data: unknown): void {
    const event = { data: JSON.stringify(data) } as MessageEvent<string>
    for (const listener of this.handlers.get(type) ?? []) listener(event)
  }

  close(): void {
    this.closed = true
  }
}

function makeSnapshot(revision: number, overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    revision,
    login: 'user@example.com',
    host: 'moxy',
    orchestrator: { engine: 'claude', model: null, effort: null },
    settings: { limitsRefreshMinutes: 5 },
    limits: [],
    conversation: [{ role: 'user', inboxId: 2, source: 'user:2', text: 'latest', at: AT2, orchestratorTurnId: null }],
    conversationCursor: `${AT2}|user|2`,
    tasks: [],
    completedTaskCount: 2,
    droppedTaskCount: 0,
    workers: [
      {
        id: 'w2',
        taskId: null,
        title: 'Recent standalone',
        why: '',
        engine: 'codex',
        model: null,
        effort: null,
        folder: '/repo',
        cwd: '/repo',
        repo: null,
        nativeSessionId: null,
        createdAt: AT2,
        status: 'completed',
        turnCount: 1,
        turnStartedAt: AT2,
      },
    ],
    standaloneWorkerCount: 2,
    learnTopics: [],
    learnHomeRunning: false,
    ...overrides,
  }
}

describe('LiveStateStore', () => {
  it('applies deltas, resyncs on revision gap, and resets on reconnect state', async () => {
    const stream = new FakeEventStream()
    const resynced = makeSnapshot(10, { settings: { limitsRefreshMinutes: 30 } })
    const transport: LiveTransport = {
      state: vi.fn(async () => resynced),
      conversation: vi.fn(async () => ({ entries: [], cursor: null })),
      closedTasks: vi.fn(async () => ({ tasks: [], workers: [], cursor: null })),
      standaloneWorkers: vi.fn(async () => ({ workers: [], cursor: null })),
    }

    const store = new LiveStateStore(transport, () => stream)
    store.connect()
    stream.emit('state', makeSnapshot(5))
    expect(store.getState().connection).toBe('live')
    expect(store.getState().snapshot?.revision).toBe(5)

    const delta: StateDelta = { prevRevision: 5, revision: 6, settings: { limitsRefreshMinutes: 15 } }
    stream.emit('delta', delta)
    expect(store.getState().snapshot?.revision).toBe(6)
    expect(store.getState().snapshot?.settings.limitsRefreshMinutes).toBe(15)

    // Revision gap (6 -> 9) triggers api.state() resync
    stream.emit('delta', { prevRevision: 8, revision: 9, settings: { limitsRefreshMinutes: 20 } } satisfies StateDelta)
    expect(transport.state).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(store.getState().snapshot?.revision).toBe(10))
    expect(store.getState().snapshot?.settings.limitsRefreshMinutes).toBe(30)

    // Reconnect sends a fresh state event
    stream.emit('state', makeSnapshot(12, { conversationCursor: null }))
    expect(store.getState().snapshot?.revision).toBe(12)
    expect(store.getState().conversation.hasOlder).toBe(false)

    store.disconnect()
    expect(stream.closed).toBe(true)
  })

  it('pages older conversation, completed tasks, and standalone workers on demand', async () => {
    const stream = new FakeEventStream()
    const transport: LiveTransport = {
      state: vi.fn(async () => makeSnapshot(1)),
      conversation: vi.fn(async () => ({
        entries: [{ role: 'user' as const, inboxId: 1, source: 'user:1', text: 'older', at: AT1, orchestratorTurnId: null }],
        cursor: null,
      })),
      closedTasks: vi.fn(async () => ({
        tasks: [
          {
            id: 'done-1',
            title: 'Done task',
            repoRoot: null,
            plan: '',
            notes: '',
            testing: '',
            status: 'completed' as const,
            revision: null,
            howToTry: 'Try it',
            statusReason: null,
            replacedBy: null,
            waitingOn: null,
            createdAt: AT1,
            updatedAt: AT1,
          },
        ],
        workers: [],
        cursor: null,
      })),
      standaloneWorkers: vi.fn(async () => ({
        workers: [
          {
            id: 'w1',
            taskId: null,
            title: 'Older standalone',
            why: '',
            engine: 'claude' as const,
            model: null,
            effort: null,
            folder: '/repo',
            cwd: '/repo',
            repo: null,
            nativeSessionId: null,
            createdAt: AT1,
            status: 'completed' as const,
            turnCount: 1,
            turnStartedAt: AT1,
          },
        ],
        cursor: null,
      })),
    }

    const store = new LiveStateStore(transport, () => stream)
    store.connect()
    stream.emit('state', makeSnapshot(1))

    store.loadOlderConversation()
    await vi.waitFor(() => expect(store.getState().snapshot?.conversation).toHaveLength(2))
    expect(store.getState().snapshot?.conversation[0]).toMatchObject({ role: 'user', text: 'older' })
    expect(store.getState().conversation.hasOlder).toBe(false)

    store.loadClosedTasks('completed')
    await vi.waitFor(() => expect(store.getState().closedTasks.completed.loaded).toBe(true))
    expect(store.getState().snapshot?.tasks.map(t => t.id)).toEqual(['done-1'])
    expect(store.getState().closedTasks.completed.hasMore).toBe(false)
    expect(store.getState().closedTasks.dropped.loaded).toBe(false)
    expect(transport.closedTasks).toHaveBeenCalledWith('completed', {})

    store.loadMoreStandaloneWorkers()
    await vi.waitFor(() => expect(store.getState().snapshot?.workers).toHaveLength(2))
    expect(store.getState().snapshot?.workers.map(w => w.id)).toEqual(['w2', 'w1'])
    expect(store.getState().standaloneWorkers.hasMore).toBe(false)

    store.disconnect()
  })
})
