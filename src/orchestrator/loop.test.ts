import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import type { OrchestratorTurn } from '../contracts/api.js'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import type { OrchestratorReply, OrchestratorRunner, OrchestratorTurnRequest } from '../engines/adapters/runner.js'
import { waitUntil } from '../testing/fixtures.js'
import { silentLog, temporaryHome } from '../testing/harness.js'
import { renderInbox } from './inbox.js'
import { OrchestratorLoop } from './loop.js'
import { ConversationStore, userMessage } from './store.js'
import type { WorkerTurnEnded } from './store.js'

class ScriptedOrchestrator implements OrchestratorRunner {
  readonly requests: OrchestratorTurnRequest[] = []
  stopped = 0
  private answers: ((reply: OrchestratorReply) => void)[] = []

  run(request: OrchestratorTurnRequest): Promise<OrchestratorReply> {
    this.requests.push(request)
    return new Promise(resolve => this.answers.push(resolve))
  }

  async stop(): Promise<void> {
    this.stopped++
    this.reply({ output: '', error: 'stopped', nativeSessionId: null })
  }

  reply(reply: OrchestratorReply): void {
    this.answers.shift()?.(reply)
  }

  async started(count: number): Promise<void> {
    await waitUntil(() => this.requests.length >= count)
    expect(this.requests).toHaveLength(count)
  }
}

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
  const orchestrator = new ScriptedOrchestrator()
  const ended: OrchestratorTurn[] = []
  const loopOn = (conversation: ConversationStore) =>
    new OrchestratorLoop({
      conversation,
      runners: () => orchestrator,
      mcp: { url: 'http://127.0.0.1:1/mcp', token: 't' },
      cwd: '/work',
      systemPrompt,
      timeoutMs: 1000,
      log: silentLog,
      onTurnEnded: turn => ended.push(turn),
    })
  const conversation = new ConversationStore(database)
  return {
    orchestrator,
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
  const { conversation, loop, orchestrator } = await setup(() => prompt.promise)
  conversation.receive(userMessage('Hello', 'preparing'))
  loop.wake()
  expect(conversation.runningTurn()).not.toBeNull()
  const stopped = loop[action]()
  if (action === 'stop') expect(await stopped).toBe(true)
  prompt.resolve('Prompt')
  await new Promise<void>(resolve => setImmediate(resolve))
  if (orchestrator.requests.length) orchestrator.reply({ output: '', error: null, nativeSessionId: null })
  await stopped
  await loop.idle()
  expect(orchestrator.requests).toEqual([])
})

it('rotates after native tool traffic exhausts the fallback budget without reported occupancy', async () => {
  const { conversation, loop, orchestrator } = await setup()
  conversation.receive(userMessage('Run checks', 'tools'))
  loop.wake()
  await orchestrator.started(1)
  orchestrator.reply({ output: 'Done', error: null, nativeSessionId: 'native', toolChars: 128000 })
  await loop.idle()
  expect(conversation.orchestrator().sessionChars).toBe(orchestrator.requests[0]!.message.length + 4 + 128000)
  conversation.receive(userMessage('Continue', 'next'))
  loop.wake()
  await orchestrator.started(2)
  expect(orchestrator.requests[1]!.nativeSessionId).toBeNull()
  orchestrator.reply({ output: 'Done', error: null, nativeSessionId: 'fresh' })
  await loop.idle()
  await loop.close()
})

describe('ConversationStore', () => {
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
    const { orchestrator, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await orchestrator.started(1)
    expect(orchestrator.requests[0]).toMatchObject({
      engine: 'claude',
      systemPrompt: 'Orchestrator prompt for claude',
      message: 'Hello',
      cwd: '/work',
      nativeSessionId: null,
    })
    orchestrator.reply({ output: 'Hi!', error: null, nativeSessionId: 'native-1' })
    await loop.idle()

    expect(ended).toMatchObject([{ status: 'completed', output: 'Hi!' }])
    expect(conversation.orchestrator().nativeSessionId).toBe('native-1')
    expect(conversation.conversation()).toMatchObject([
      { role: 'user', text: 'Hello', orchestratorTurnId: ended[0]?.id },
      { role: 'orchestrator', turn: { output: 'Hi!' } },
    ])
  })

  it('batches what arrives during a turn into the next one', async () => {
    const { orchestrator, loop, conversation } = await setup()
    conversation.receive(userMessage('first', 'a'))
    loop.wake()
    await orchestrator.started(1)
    conversation.receive(userMessage('second', 'b'))
    loop.wake()
    conversation.receive(userMessage('third', 'c'))
    loop.wake()
    orchestrator.reply({ output: 'ok', error: null, nativeSessionId: null })
    await orchestrator.started(2)
    expect(orchestrator.requests[1]?.message).toBe('second\n\nthird')
    orchestrator.reply({ output: 'ok', error: null, nativeSessionId: null })
    await loop.idle()
  })

  it('records a failed turn when no runner can orchestrate', async () => {
    const { conversation, ended } = await setup()
    const loop = new OrchestratorLoop({
      conversation,
      runners: () => {
        throw new Error('Cursor cannot orchestrate Moxy')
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
    expect(ended).toMatchObject([{ status: 'failed', error: 'Cursor cannot orchestrate Moxy' }])
  })

  it('interrupts the running turn on close and leaves its messages for the next start', async () => {
    const { orchestrator, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await orchestrator.started(1)
    await loop.close()

    expect(orchestrator.stopped).toBe(1)
    expect(ended).toMatchObject([{ status: 'cancelled', error: 'Moxy stopped during this turn' }])
    expect(conversation.beginTurn()?.items).toMatchObject([{ source: 'user:a', interruptedDeliveries: 1 }])
  })

  it('stops the running turn without running its messages again, then answers what was queued', async () => {
    const { orchestrator, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await orchestrator.started(1)
    conversation.receive(userMessage('Later', 'b'))
    expect(await loop.stop()).toBe(true)
    await orchestrator.started(2)

    expect(ended[0]).toMatchObject({ status: 'cancelled', error: 'Stopped by the user' })
    expect(orchestrator.requests[1]?.message).toBe('Later')
    orchestrator.reply({ output: 'ok', error: null, nativeSessionId: null })
    await loop.idle()
    expect(await loop.stop()).toBe(false)
  })

  it('sends queued messages now by interrupting the turn and answering everything together', async () => {
    const { orchestrator, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await orchestrator.started(1)
    conversation.receive(userMessage('Actually, this first', 'b'))
    expect(await loop.sendNow()).toBe(true)
    await orchestrator.started(2)

    expect(ended[0]).toMatchObject({ status: 'cancelled' })
    expect(orchestrator.requests[1]?.message).toContain('Hello\n\nActually, this first')
    orchestrator.reply({ output: 'ok', error: null, nativeSessionId: null })
    await loop.idle()
  })

  it('retries a failed turn once and hides it from then on', async () => {
    const { orchestrator, loop, conversation, ended } = await setup()
    conversation.receive(userMessage('Hello', 'a'))
    loop.wake()
    await orchestrator.started(1)
    orchestrator.reply({ output: '', error: 'usage limit reached', nativeSessionId: null })
    await loop.idle()
    const failed = ended[0]!
    expect(failed).toMatchObject({ status: 'failed', retried: false })

    expect(conversation.retryTurn(failed.id)).toMatchObject({ retried: true })
    expect(() => conversation.retryTurn(failed.id)).toThrow('already retried')
    loop.wake()
    await orchestrator.started(2)
    expect(orchestrator.requests[1]?.message).toBe('Hello')
    orchestrator.reply({ output: 'Hi!', error: null, nativeSessionId: null })
    await loop.idle()
    expect(conversation.conversation()).toMatchObject([
      { role: 'user', text: 'Hello', orchestratorTurnId: ended[1]?.id },
      { role: 'orchestrator', turn: { id: failed.id, retried: true } },
      { role: 'orchestrator', turn: { output: 'Hi!' } },
    ])
  })
})
