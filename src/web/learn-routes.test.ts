import { utimes } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import type { Moxy } from '../app.js'
import type { OrchestratorTurn, PostedMessage, Snapshot } from '../contracts/api.js'
import { LEARN_AREAS } from '../contracts/learn.js'
import type { LearnChatState } from '../contracts/learn.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import type { FakeTurnAnswer } from '../testing/fake-adapter.js'
import { temporaryHome } from '../testing/harness.js'
import { ALLOWED_LOGIN, startTestMoxy, webCall as call, webJson as json } from '../testing/test-moxy.js'

const OBJECTIVES = [
  { label: 'Explain wave-particle duality', passBar: 'Describes interference and photoelectric evidence in own words.' },
  { label: 'Apply the uncertainty principle', passBar: 'Computes conjugate spread bounds on an unseen example.' },
  { label: 'Interpret wavefunctions', passBar: 'Relates Born probability density to measurement outcomes.' },
]

function upload(moxy: Moxy, file: { name: string; type?: string; body: string }): Promise<Response> {
  return fetch(`http://127.0.0.1:${moxy.webPort}/api/uploads`, {
    method: 'POST',
    body: file.body,
    headers: {
      'Tailscale-User-Login': ALLOWED_LOGIN,
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      'X-File-Type': file.type ?? 'text/plain',
    },
  })
}

function answerLast(adapter: FakeAdapter, answer: FakeTurnAnswer, index = -1): void {
  const record = adapter.records.at(index)
  if (!record) throw new Error('Expected FakeAdapter session record')
  adapter.answer(record.key, answer)
}

describe('learn web routes', () => {
  it('includes the 10 seeded Areas and learnHomeRunning in the snapshot without chat history', async () => {
    const adapter = new FakeAdapter()
    const moxy = await startTestMoxy({ adapters: adapter })

    const initial = await json<Snapshot>(call(moxy, '/api/state'))
    expect(initial.learnHomeRunning).toBe(false)
    expect(initial.learnTopics.map(topic => ({ id: topic.id, title: topic.title }))).toEqual(LEARN_AREAS)
    for (const topic of initial.learnTopics) {
      expect(topic).not.toHaveProperty('entries')
      expect(topic).not.toHaveProperty('turns')
      expect(topic).not.toHaveProperty('objectives')
    }

    const posted = await json<PostedMessage>(
      call(moxy, '/api/learn/chats/home/messages', { method: 'POST', body: { text: 'Map physics for me', id: 'home-1' } }),
    )
    expect(posted).toEqual({ source: 'user:home-1', received: true })
    await adapter.promptCount(1)

    const runningSnapshot = await json<Snapshot>(call(moxy, '/api/state'))
    expect(runningSnapshot.learnHomeRunning).toBe(true)

    answerLast(adapter, { output: 'Let us explore physics under Science.', error: null, nativeSessionId: 'learn-home-1' })
    await moxy.learn.settled('home')

    const finishedSnapshot = await json<Snapshot>(call(moxy, '/api/state'))
    expect(finishedSnapshot.learnHomeRunning).toBe(false)
    expect(finishedSnapshot.conversation).toEqual([])
  })

  it('serves GET, POST messages (idempotent on client id), stop, and retry for Home and topic chats while keeping the coding inbox empty', async () => {
    const adapter = new FakeAdapter()
    const moxy = await startTestMoxy({ adapters: adapter })
    const quantum = moxy.learn.createTopic({ id: 'quantum', title: 'Quantum Mechanics', parents: ['science'] })
    moxy.learn.setObjectives(quantum.id, OBJECTIVES)

    const emptyChat = await json<LearnChatState>(call(moxy, '/api/learn/chats/quantum'))
    expect(emptyChat.topic).toMatchObject({ id: 'quantum', title: 'Quantum Mechanics', parents: ['science'], score: 0, running: false })
    expect(emptyChat.objectives).toHaveLength(3)
    expect(emptyChat.entries).toEqual([])
    expect(emptyChat.running).toBe(false)
    expect(emptyChat.history).toEqual([])

    const first = await json<PostedMessage>(
      call(moxy, '/api/learn/chats/quantum/messages', {
        method: 'POST',
        body: { text: 'Interference and photoelectric effect show wave and particle behavior.', id: 'msg-1' },
      }),
    )
    expect(first).toEqual({ source: 'user:msg-1', received: true })

    const duplicate = await json<PostedMessage>(
      call(moxy, '/api/learn/chats/quantum/messages', {
        method: 'POST',
        body: { text: 'Interference and photoelectric effect show wave and particle behavior.', id: 'msg-1' },
      }),
    )
    expect(duplicate).toEqual({ source: 'user:msg-1', received: false })

    const concurrent = await call(moxy, '/api/learn/chats/quantum/messages', {
      method: 'POST',
      body: { text: 'Another message while running', id: 'msg-2' },
    })
    expect(concurrent.status).toBe(400)
    expect(await concurrent.json()).toEqual({ error: 'A turn is already in progress for this chat; wait for it or stop it first.' })

    await adapter.promptCount(1)
    const objectiveId = emptyChat.objectives[0]?.id ?? -1
    moxy.learn.updateObjective('topic:quantum', {
      objectiveId,
      state: 'limited',
      quote: 'Interference and photoelectric effect',
      rationale: 'Identifies both key pieces of evidence.',
    })

    const whileRunning = await json<LearnChatState>(call(moxy, '/api/learn/chats/quantum'))
    expect(whileRunning.running).toBe(true)
    expect(whileRunning.topic?.running).toBe(true)
    expect(whileRunning.history).toHaveLength(1)
    expect(whileRunning.history[0]).toMatchObject({ objectiveId, previousState: 'untested', state: 'limited' })

    const stopped = await json<{ stopped: boolean }>(call(moxy, '/api/learn/chats/quantum/stop', { method: 'POST', body: {} }))
    expect(stopped).toEqual({ stopped: true })
    await moxy.learn.settled('topic:quantum')
    expect(await json<{ stopped: boolean }>(call(moxy, '/api/learn/chats/quantum/stop', { method: 'POST', body: {} }))).toEqual({
      stopped: false,
    })

    await call(moxy, '/api/learn/chats/quantum/messages', { method: 'POST', body: { text: 'Try again after stop', id: 'msg-3' } })
    await adapter.promptCount(2)
    answerLast(adapter, { output: '', error: 'tutor rate limit reached', nativeSessionId: null })
    await moxy.learn.settled('topic:quantum')

    const afterFailure = await json<LearnChatState>(call(moxy, '/api/learn/chats/quantum'))
    const failedEntry = afterFailure.entries.at(-1)
    expect(failedEntry).toMatchObject({ role: 'orchestrator', turn: { status: 'failed', error: 'tutor rate limit reached' } })
    const failedTurnId = failedEntry?.role === 'orchestrator' ? failedEntry.turn.id : -1

    const retriedTurn = await json<OrchestratorTurn>(
      call(moxy, '/api/learn/chats/quantum/retry', {
        method: 'POST',
        body: { turnId: failedTurnId, settings: { engine: 'codex', model: 'gpt-5', effort: 'high' } },
      }),
    )
    expect(retriedTurn).toMatchObject({ engine: 'codex', model: 'gpt-5', effort: 'high', status: 'in_progress' })
    await adapter.promptCount(3)
    answerLast(adapter, { output: 'Great explanation of wave-particle duality!', error: null, nativeSessionId: 'learn-q-2' })
    await moxy.learn.settled('topic:quantum')

    const finalChat = await json<LearnChatState>(call(moxy, '/api/learn/chats/quantum'))
    expect(finalChat.running).toBe(false)
    expect(finalChat.entries).toHaveLength(6)
    expect(finalChat.entries.at(-1)).toMatchObject({
      role: 'orchestrator',
      turn: { status: 'completed', output: 'Great explanation of wave-particle duality!', engine: 'codex' },
    })

    const snapshot = await json<Snapshot>(call(moxy, '/api/state'))
    expect(snapshot.orchestrator).toEqual({ engine: 'codex', model: 'gpt-5', effort: 'high' })
    expect(snapshot.conversation).toEqual([])
    expect(moxy.conversation.conversation()).toEqual([])
  })

  it('maps unknown topics and turns to 404 and bad inputs to 400', async () => {
    const adapter = new FakeAdapter()
    const moxy = await startTestMoxy({ adapters: adapter })

    for (const [path, method, body] of [
      ['/api/learn/chats/no-such-topic', 'GET', undefined],
      ['/api/learn/chats/no-such-topic/messages', 'POST', { text: 'hello' }],
      ['/api/learn/chats/no-such-topic/stop', 'POST', {}],
      ['/api/learn/chats/no-such-topic/retry', 'POST', { turnId: 1 }],
      ['/api/learn/chats/home/retry', 'POST', { turnId: 999 }],
      ['/api/learn/chats/home/unknown', 'POST', {}],
    ] as const) {
      const response = await call(moxy, path, { method, ...(body !== undefined ? { body } : {}) })
      expect(response.status).toBe(404)
    }

    const emptyMessage = await call(moxy, '/api/learn/chats/home/messages', { method: 'POST', body: { text: '   ' } })
    expect(emptyMessage.status).toBe(400)
    expect(await emptyMessage.json()).toEqual({ error: 'text: text is required' })

    const badRetryBody = await call(moxy, '/api/learn/chats/home/retry', { method: 'POST', body: {} })
    expect(badRetryBody.status).toBe(400)

    await call(moxy, '/api/learn/chats/home/messages', { method: 'POST', body: { text: 'First question', id: 'ok-1' } })
    await adapter.promptCount(1)
    answerLast(adapter, { output: 'First answer', error: null, nativeSessionId: 'native-1' })
    await moxy.learn.settled('home')

    const completedChat = await json<LearnChatState>(call(moxy, '/api/learn/chats/home'))
    const completedTurnId = completedChat.entries.find(entry => entry.role === 'orchestrator')?.turn.id ?? -1
    const retryCompleted = await call(moxy, '/api/learn/chats/home/retry', { method: 'POST', body: { turnId: completedTurnId } })
    expect(retryCompleted.status).toBe(400)
    expect(await retryCompleted.json()).toEqual({
      error: `learn turn ${completedTurnId} is completed; only a failed turn can be retried`,
    })
  })

  it('claims Learn attachments and retains them across the upload sweep and daemon restart', async () => {
    const home = await temporaryHome()
    const moxy = await startTestMoxy({ home })

    const learnUpload = await json<{ id: string }>(upload(moxy, { name: 'diagram.txt', body: 'study notes' }))
    const abandonedUpload = await json<{ id: string }>(upload(moxy, { name: 'abandoned.txt', body: 'expired draft' }))

    const posted = await json<PostedMessage>(
      call(moxy, '/api/learn/chats/home/messages', {
        method: 'POST',
        body: { text: 'Review my notes', id: 'att-1', attachments: [learnUpload.id] },
      }),
    )
    expect(posted).toEqual({ source: 'user:att-1', received: true })
    await moxy.learn.settled('home')

    const homeChat = await json<LearnChatState>(call(moxy, '/api/learn/chats/home'))
    expect(homeChat.entries[0]).toMatchObject({
      role: 'user',
      text: 'Review my notes',
      attachments: [{ id: learnUpload.id, name: 'diagram.txt', size: 11 }],
    })

    const ageMs = 25 * 60 * 60 * 1000
    const old = new Date(Date.now() - ageMs)
    await utimes(join(moxy.paths.uploads, learnUpload.id), old, old)
    await utimes(join(moxy.paths.uploads, abandonedUpload.id), old, old)
    await moxy.stop()

    const restarted = await startTestMoxy({ home })
    expect((await call(restarted, `/api/uploads/${abandonedUpload.id}`)).status).toBe(404)
    const kept = await call(restarted, `/api/uploads/${learnUpload.id}`)
    expect(kept.status).toBe(200)
    expect(await kept.text()).toBe('study notes')
  })
})
