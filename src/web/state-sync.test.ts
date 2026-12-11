import { describe, expect, it } from 'vitest'

import type { ConversationPage, Snapshot, StateDelta, TaskPage, WorkerPage } from '../contracts/api.js'
import { userMessage } from '../orchestrator/store.js'
import { brief, temporaryHome } from '../testing/harness.js'
import { startTestMoxy, webCall as call, webJson as json } from '../testing/test-moxy.js'
import { INITIAL_CONVERSATION_LIMIT, INITIAL_STANDALONE_WORKER_LIMIT } from './state-sync.js'

describe('web paging and SSE deltas', () => {
  it('returns only the recent conversation window, open tasks, and recent workers in /api/state, and pages older records on demand', async () => {
    const moxy = await startTestMoxy()

    for (let i = 1; i <= INITIAL_CONVERSATION_LIMIT + 15; i++) {
      moxy.conversation.receive(userMessage(`Message ${i}`, `msg-${i}`))
    }

    const openTask = await moxy.tasks.create({ title: 'Open task' })
    const droppedTask = await moxy.tasks.create({ title: 'Dropped task' })
    await moxy.tasks.update(droppedTask.id, { status: 'dropped', reason: 'Abandoned' })
    const completedIds: string[] = []
    for (let i = 1; i <= 5; i++) {
      const task = await moxy.tasks.create({ title: `Completed task ${i}` })
      await moxy.tasks.update(task.id, { status: 'completed', howToTry: `Try ${i}` })
      completedIds.push(task.id)
    }

    const folder = await temporaryHome()
    for (let i = 1; i <= INITIAL_STANDALONE_WORKER_LIMIT + 4; i++) {
      const worker = await moxy.workers.start({ folder, engine: 'claude', ...brief(`Standalone ${i}`), title: `Standalone ${i}` })
      await moxy.workers.settled(worker.id)
    }
    const openWorker = await moxy.tasks.startWorker(openTask.id, { folder, engine: 'claude', ...brief('Open work'), title: 'Open worker' })
    await moxy.workers.settled(openWorker.id)

    const state = await json<Snapshot>(call(moxy, '/api/state'))
    expect(state.conversation).toHaveLength(INITIAL_CONVERSATION_LIMIT)
    expect(state.conversationCursor).not.toBeNull()
    expect(state.tasks.map(t => t.id)).toEqual([openTask.id])
    expect(state.completedTaskCount).toBe(5)
    expect(state.droppedTaskCount).toBe(1)
    expect(state.tasks.map(t => t.status)).not.toContain('dropped')
    expect(await json<TaskPage>(call(moxy, '/api/tasks?status=dropped'))).toMatchObject({ tasks: [{ id: droppedTask.id }], cursor: null })
    expect(state.standaloneWorkerCount).toBe(INITIAL_STANDALONE_WORKER_LIMIT + 4)
    expect(state.workers.some(w => w.id === openWorker.id)).toBe(true)
    expect(state.workers.filter(w => w.taskId === null)).toHaveLength(INITIAL_STANDALONE_WORKER_LIMIT)

    const seenMessages = [...state.conversation]
    let cursor = state.conversationCursor
    while (cursor) {
      const page = await json<ConversationPage>(call(moxy, `/api/conversation?limit=25&before=${encodeURIComponent(cursor)}`))
      seenMessages.unshift(...page.entries)
      cursor = page.cursor
    }
    const fullConversation = moxy.orchestrator.conversation()
    expect(seenMessages).toHaveLength(fullConversation.length)
    expect(seenMessages.filter(entry => entry.role === 'user')).toHaveLength(INITIAL_CONVERSATION_LIMIT + 15)
    expect(seenMessages[0]).toMatchObject({ role: 'user', text: 'Message 1' })

    const completedPage1 = await json<TaskPage>(call(moxy, '/api/tasks?status=completed&limit=3'))
    expect(completedPage1.tasks).toHaveLength(3)
    expect(completedPage1.cursor).not.toBeNull()
    const completedPage2 = await json<TaskPage>(
      call(moxy, `/api/tasks?status=completed&limit=3&before=${encodeURIComponent(completedPage1.cursor as string)}`),
    )
    expect(completedPage2.tasks).toHaveLength(2)
    expect(completedPage2.cursor).toBeNull()
    expect(new Set([...completedPage1.tasks, ...completedPage2.tasks].map(t => t.id))).toEqual(new Set(completedIds))

    const workerPage1 = await json<WorkerPage>(call(moxy, '/api/workers?standalone=true&limit=15'))
    expect(workerPage1.workers).toHaveLength(15)
    expect(workerPage1.cursor).not.toBeNull()
    const workerPage2 = await json<WorkerPage>(
      call(moxy, `/api/workers?standalone=true&limit=15&before=${encodeURIComponent(workerPage1.cursor as string)}`),
    )
    expect(workerPage2.workers).toHaveLength(INITIAL_STANDALONE_WORKER_LIMIT + 4 - 15)
    expect(workerPage2.cursor).toBeNull()

    expect((await call(moxy, '/api/conversation?before=bad')).status).toBe(400)
    expect((await call(moxy, '/api/conversation?limit=0')).status).toBe(400)
    expect((await call(moxy, '/api/tasks?status=unknown')).status).toBe(400)
  })

  it('streams compact delta events containing only changed fields after the initial state', async () => {
    const moxy = await startTestMoxy()
    for (let i = 1; i <= 10; i++) {
      moxy.conversation.receive(userMessage(`Seed message ${i}`, `seed-${i}`))
    }

    const response = await call(moxy, '/api/events')
    if (!response.body) throw new Error('Expected SSE response body')
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffered = ''

    const nextEvent = async (): Promise<{ kind: string; raw: string }> => {
      for (;;) {
        const end = buffered.indexOf('\n\n')
        if (end >= 0) {
          const chunk = buffered.slice(0, end)
          buffered = buffered.slice(end + 2)
          const match = /^event: (\w+)\ndata: (.*)$/m.exec(chunk)
          if (match?.[1] && match[2]) return { kind: match[1], raw: match[2] }
          continue
        }
        const { value, done } = await reader.read()
        if (done) throw new Error('SSE closed early')
        buffered += value
      }
    }

    try {
      const first = await nextEvent()
      expect(first.kind).toBe('state')
      const initial = JSON.parse(first.raw) as Snapshot

      await call(moxy, '/api/settings', { method: 'POST', body: { limitsRefreshMinutes: 12 } })
      const second = await nextEvent()
      expect(second.kind).toBe('delta')
      const delta = JSON.parse(second.raw) as StateDelta
      expect(delta.prevRevision).toBe(initial.revision)
      expect(delta.revision).toBe(initial.revision + 1)
      expect(delta.settings).toEqual({ limitsRefreshMinutes: 12 })
      expect(delta.messages).toBeUndefined()
      expect(delta.tasks).toBeUndefined()
      expect(delta.workers).toBeUndefined()
      expect(delta.learnTopics).toBeUndefined()
      expect(second.raw.length).toBeLessThan(first.raw.length / 4)
    } finally {
      await reader.cancel()
    }
  })
})
