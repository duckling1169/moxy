import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import type { OrchestratorTurn } from '../contracts/api.js'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { ORCHESTRATOR_BUILT_IN_TOOLS } from '../engines/adapters/adapter.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import type { FakeTurnAnswer } from '../testing/fake-adapter.js'
import { silentLog, temporaryHome } from '../testing/harness.js'
import { renderInbox } from './inbox.js'
import { OrchestratorLoop } from './loop.js'
import { ConversationStore, userMessage } from './store.js'
import type { WorkerTurnEnded } from './store.js'

const workerEvent = (overrides: Partial<WorkerTurnEnded> = {}): WorkerTurnEnded => ({
  workerId: 'w1',
  taskId: 't1',
  title: 'Fix the bug',
  turn: 1,
  status: 'completed',
  output: 'Fixed it.',
  error: null,
  ...overrides,
})

async function setup(systemPrompt = async (engine: string) => `Orchestrator prompt for ${engine}`) {
  const path = join(await temporaryHome(), 'moxy.db')
  let database = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const adapter = new FakeAdapter()
  const ended: OrchestratorTurn[] = []
  const loopOn = (conversation: ConversationStore) =>
    new OrchestratorLoop({
      conversation,
      adapters: adapter,
      mcp: { url: 'http://127.0.0.1:1/mcp', token: 't' },
      cwd: '/work',
      systemPrompt,
      timeoutMs: 1000,
      log: silentLog,
      onTurnEnded: turn => ended.push(turn),
    })
  const conversation = new ConversationStore(database)
  const started = async (count: number) => {
    await adapter.promptCount(count)
    expect(adapter.prompts()).toHaveLength(count)
  }
  const reply = (answer: FakeTurnAnswer) => {
    const key = adapter.records.at(-1)?.key
    if (key) adapter.answer(key, answer)
  }
  return {
    adapter,
    started,
    reply,
    ended,
    conversation,
    loop: loopOn(conversation),
    reopen: () => {
      database.close()
      database = Database.open(path, MOXY_SCHEMA)
      return new ConversationStore(database)
    },
  }
}

it.each(['stop', 'close'] as const)('does not launch an orchestrator turn after %s during prompt preparation', async action => {
  const prompt = Promise.withResolvers<string>()
  const { conversation, loop, adapter } = await setup(() => prompt.promise)
  conversation.receive(userMessage('Hello', 'preparing'))
  loop.wake()
  expect(conversation.runningTurn()).not.toBeNull()
  const stopped = loop[action]()
  if (action === 'stop') expect(await stopped).toBe(true)
  prompt.resolve('Prompt')
  await new Promise<void>(resolve => setImmediate(resolve))
  await stopped
  await loop.idle()
  expect(adapter.records).toEqual([])
})

describe('ConversationStore', () => {
  it('serializes a completed progress ping with its summary after reopening', async () => {
    const { conversation, reopen } = await setup()
    conversation.receive(userMessage('Start', 'start'))
    const begun = conversation.beginTurn()
    if (!begun) throw new Error('Missing turn')
    conversation.endTurn(begun.turn.id, {
      status: 'completed',
      output: '[[collapse: Started]]\nWorker is running.',
      error: null,
      nativeSessionId: null,
    })
    expect(reopen().conversationPage().entries.at(-1)).toMatchObject({
      role: 'orchestrator',
      turn: { summary: 'Started', collapsed: true, output: 'Worker is running.' },
    })
  })
  it('streams text while a turn runs and stores progress beside the final answer when it completes', async () => {
    const { adapter, started, reply, loop, conversation } = await setup()
    conversation.receive(userMessage('Start', 'start'))
    loop.wake()
    await started(1)
    const key = adapter.records[0]?.key ?? ''
    adapter.stream(key, 'Checking.')
    adapter.stream(key, ' Almost.')
    expect(conversation.runningTurn()).toMatchObject({ output: 'Checking. Almost.', progress: [] })
    reply({ output: 'Done.', progress: ['Checking.'], error: null, nativeSessionId: 'n' })
    await loop.idle()
    expect(conversation.conversationPage().entries.at(-1)).toMatchObject({
      turn: { status: 'completed', output: 'Done.', progress: ['Checking.'] },
    })
  })

  it('keeps streamed text when a turn fails or is stopped', async () => {
    const { adapter, started, reply, loop, conversation } = await setup()
    conversation.receive(userMessage('Start', 'start'))
    loop.wake()
    await started(1)
    adapter.stream(adapter.records[0]?.key ?? '', 'Checked the files.')
    reply({ output: '', error: 'Disconnected', nativeSessionId: null })
    await loop.idle()
    expect(conversation.conversationPage().entries.at(-1)).toMatchObject({
      turn: { status: 'failed', output: 'Checked the files.', progress: [] },
    })
    conversation.receive(userMessage('Again', 'again'))
    loop.wake()
    await started(2)
    adapter.stream(adapter.records[1]?.key ?? '', 'Half.')
    await loop.stop()
    adapter.stream(adapter.records[1]?.key ?? '', 'late')
    await loop.idle()
    expect(conversation.conversationPage().entries.at(-1)).toMatchObject({ turn: { status: 'cancelled', output: 'Half.' } })
  })

  it('drops a second item from the same source', async () => {
    const { conversation } = await setup()
    expect(conversation.receive(userMessage('hi', 'a'))).toBe(true)
    expect(conversation.receive(userMessage('hi again', 'a'))).toBe(false)
    expect(conversation.beginTurn()?.items).toHaveLength(1)
  })

  it('puts every pending item into one turn and starts no second turn while one runs', async () => {
    const { conversation } = await setup()
    conversation.receive(userMessage('one', 'a'))
    conversation.receive({ kind: 'worker_turn_ended', source: 'worker:w1:1', body: workerEvent() })
    const begun = conversation.beginTurn()
    expect(begun?.items.map(item => item.source)).toEqual(['user:a', 'worker:w1:1'])
    conversation.receive(userMessage('two', 'b'))
    expect(conversation.beginTurn()).toBeNull()
  })

  it('delivers the items of an interrupted turn again', async () => {
    const { conversation, reopen } = await setup()
    conversation.receive(userMessage('one', 'a'))
    conversation.beginTurn()
    const reopened = reopen()
    expect(reopened.interruptRunningTurn('restarted')).toMatchObject({ status: 'cancelled', error: 'restarted' })
    const again = reopened.beginTurn()
    expect(again?.items).toMatchObject([{ source: 'user:a', interruptedDeliveries: 1 }])
  })
})

describe('renderInbox', () => {
  it('puts user messages first, then worker events with an excerpt and a redelivery note', () => {
    const base = { receivedAt: '', orchestratorTurnId: 1 }
    const text = renderInbox([
      {
        ...base,
        id: 2,
        kind: 'worker_turn_ended',
        source: 'worker:w1:1',
        body: workerEvent({ output: 'x'.repeat(2000) }),
        interruptedDeliveries: 0,
      },
      { ...base, id: 1, kind: 'user_message', source: 'user:a', body: { text: 'Status?' }, interruptedDeliveries: 1 },
    ])
    expect(text.startsWith('Status?\n\n[moxy] Worker w1 "Fix the bug" (task t1) completed turn 1.')).toBe(true)
    expect(text).toContain(`${'x'.repeat(1500)}…\nRead it in full with worker_result w1.`)
    expect(text).toContain('Your last turn was interrupted')
  })
})

describe('OrchestratorLoop', () => {
  it('answers a message and keeps the native session for the next turn', async () => {
    const { adapter, started, reply, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await started(1)
    expect(adapter.records[0]).toMatchObject({
      resumeSessionId: null,
      options: {
        engine: 'claude',
        systemPrompt: 'Orchestrator prompt for claude',
        builtInTools: ORCHESTRATOR_BUILT_IN_TOOLS,
        cwd: '/work',
      },
      prompts: ['Hello'],
    })
    reply({ output: 'Hi!', error: null, nativeSessionId: 'native-1' })
    await loop.idle()

    expect(ended).toMatchObject([{ status: 'completed', output: 'Hi!' }])
    expect(conversation.orchestrator().nativeSessionId).toBe('native-1')
    expect(conversation.conversation()).toMatchObject([
      { role: 'user', text: 'Hello', orchestratorTurnId: ended[0]?.id },
      { role: 'orchestrator', turn: { output: 'Hi!' } },
    ])
  })

  it('batches what arrives during a turn into the next one', async () => {
    const { adapter, started, reply, loop, conversation } = await setup()
    conversation.receive(userMessage('first', 'a'))
    loop.wake()
    await started(1)
    conversation.receive(userMessage('second', 'b'))
    loop.wake()
    conversation.receive(userMessage('third', 'c'))
    loop.wake()
    reply({ output: 'ok', error: null, nativeSessionId: null })
    await started(2)
    expect(adapter.records[1]?.prompts[0]).toBe('second\n\nthird')
    reply({ output: 'ok', error: null, nativeSessionId: null })
    await loop.idle()
  })

  it('records a failed turn when no adapter can run the orchestrator', async () => {
    const { conversation, ended } = await setup()
    const loop = new OrchestratorLoop({
      conversation,
      adapters: {
        forEngine: () => {
          throw new Error('No adapter for orchestrator')
        },
      },
      mcp: { url: '', token: '' },
      cwd: '/work',
      systemPrompt: async engine => `Orchestrator prompt for ${engine}`,
      timeoutMs: 1000,
      log: silentLog,
      onTurnEnded: turn => ended.push(turn),
    })
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await loop.idle()
    expect(ended).toMatchObject([{ status: 'failed', error: 'No adapter for orchestrator' }])
  })

  it('interrupts the running turn on close and leaves its messages for the next start', async () => {
    const { adapter, started, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await started(1)
    await loop.close()

    expect(adapter.records[0]?.cancelled).toBe(true)
    expect(ended).toMatchObject([{ status: 'cancelled', error: 'Moxy stopped during this turn' }])
    expect(conversation.beginTurn()?.items).toMatchObject([{ source: 'user:a', interruptedDeliveries: 1 }])
  })

  it('stops the running turn without running its messages again, then answers what was queued', async () => {
    const { adapter, started, reply, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await started(1)
    conversation.receive(userMessage('Later', 'b'))
    expect(await loop.stop()).toBe(true)
    await started(2)

    expect(ended[0]).toMatchObject({ status: 'cancelled', error: 'Stopped by the user' })
    expect(adapter.records[1]?.prompts[0]).toBe('Later')
    reply({ output: 'ok', error: null, nativeSessionId: null })
    await loop.idle()
    expect(await loop.stop()).toBe(false)
  })

  it('sends queued messages now by interrupting the turn and answering everything together', async () => {
    const { adapter, started, reply, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await started(1)
    conversation.receive(userMessage('Actually, this first', 'b'))
    expect(await loop.sendNow()).toBe(true)
    await started(2)

    expect(ended[0]).toMatchObject({ status: 'cancelled' })
    expect(adapter.records[1]?.prompts[0]).toContain('Hello\n\nActually, this first')
    reply({ output: 'ok', error: null, nativeSessionId: null })
    await loop.idle()
  })

  it('retries a failed turn once and hides it from then on', async () => {
    const { adapter, started, reply, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await started(1)
    reply({ output: '', error: 'usage limit reached', nativeSessionId: null })
    await loop.idle()
    const failed = ended[0]
    if (!failed) throw new Error('Expected failed turn')
    expect(failed).toMatchObject({ status: 'failed', retried: false })

    expect(conversation.retryTurn(failed.id)).toMatchObject({ retried: true })
    expect(() => conversation.retryTurn(failed.id)).toThrow('already retried')
    loop.wake()
    await started(2)
    expect(adapter.records[1]?.prompts[0]).toBe('Hello')
    reply({ output: 'Hi!', error: null, nativeSessionId: null })
    await loop.idle()
    expect(conversation.conversation()).toMatchObject([
      { role: 'user', text: 'Hello', orchestratorTurnId: ended[1]?.id },
      { role: 'orchestrator', turn: { id: failed.id, retried: true } },
      { role: 'orchestrator', turn: { output: 'Hi!' } },
    ])
  })
})
