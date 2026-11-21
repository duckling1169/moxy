import { join } from 'node:path'

import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import { silentLog, temporaryHome } from '../testing/harness.js'
import { OrchestratorLoop } from './loop.js'
import { ConversationStore, userMessage } from './store.js'

async function setup() {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { database, conversation: new ConversationStore(database) }
}

function mustBeginTurn(conversation: ConversationStore) {
  const begun = conversation.beginTurn()
  if (!begun) throw new Error('Expected orchestrator turn')
  return begun
}

it('prefers current official occupancy over the character fallback and falls back when usage is absent', async () => {
  const { conversation } = await setup()
  conversation.receive(userMessage('First', 'one'))
  const first = mustBeginTurn(conversation)
  conversation.endTurn(first.turn.id, {
    status: 'completed',
    output: 'Done',
    error: null,
    nativeSessionId: 'native',
    inputChars: 128000,
    context: { used: 10, limit: 100 },
  })
  conversation.receive(userMessage('Next', 'two'))
  const second = mustBeginTurn(conversation)
  expect(second.nativeSessionId).toBe('native')
  conversation.endTurn(second.turn.id, { status: 'completed', output: 'Done', error: null, nativeSessionId: 'native' })
  conversation.receive(userMessage('Again', 'three'))
  expect(mustBeginTurn(conversation).nativeSessionId).toBeNull()
})

it('counts observed tool traffic only for its running turn and rotates at the next boundary', async () => {
  const { conversation } = await setup()
  conversation.receive(userMessage('First', 'one'))
  const first = mustBeginTurn(conversation)
  conversation.recordToolTraffic(first.turn.id, 128000)
  expect(conversation.runningTurn()?.id).toBe(first.turn.id)
  conversation.endTurn(first.turn.id, { status: 'completed', output: 'Done', error: null, nativeSessionId: 'native' })
  conversation.receive(userMessage('Next', 'two'))
  const second = mustBeginTurn(conversation)
  expect(second.nativeSessionId).toBeNull()
  conversation.recordToolTraffic(first.turn.id, 128000)
  expect(conversation.orchestrator().sessionChars).toBe(0)
  conversation.configure({ engine: 'codex', model: null, effort: null })
  conversation.recordToolTraffic(second.turn.id, 128000)
  expect(conversation.orchestrator().sessionChars).toBe(0)
})

it('switches at the boundary and refuses to persist a late native session from the old engine', async () => {
  const { conversation } = await setup()
  conversation.receive(userMessage('First', 'one'))
  const first = mustBeginTurn(conversation)
  conversation.configure({ engine: 'codex', model: 'new-model', effort: 'high' })
  conversation.endTurn(first.turn.id, { status: 'completed', output: 'First answer', error: null, nativeSessionId: 'claude-session' })
  expect(conversation.orchestrator()).toMatchObject({ engine: 'codex', nativeSessionId: null })
  conversation.receive(userMessage('Second', 'two'))
  const next = mustBeginTurn(conversation)
  expect(next.turn).toMatchObject({ engine: 'codex', model: 'new-model', effort: 'high' })
  expect(next.nativeSessionId).toBeNull()
})

it('starts fresh for model changes and atomic switch-and-retry without losing the failed inbox', async () => {
  const { conversation } = await setup()
  conversation.receive(userMessage('Keep my task', 'one'))
  const first = mustBeginTurn(conversation)
  conversation.endTurn(first.turn.id, { status: 'failed', output: null, error: 'limit exhausted', nativeSessionId: 'old-session' })
  conversation.retryTurn(first.turn.id, { engine: 'codex', model: null, effort: null })
  const next = mustBeginTurn(conversation)
  expect(next.turn.engine).toBe('codex')
  expect(next.nativeSessionId).toBeNull()
  expect(next.items).toMatchObject([{ body: { text: 'Keep my task' } }])
  conversation.endTurn(next.turn.id, { status: 'completed', output: 'Done', error: null, nativeSessionId: 'codex-session' })
  conversation.configure({ engine: 'codex', model: 'different-model', effort: null })
  expect(conversation.orchestrator().nativeSessionId).toBeNull()
  expect(() => conversation.retryTurn(first.turn.id, { engine: 'claude', model: null, effort: null })).toThrow('already retried')
  expect(conversation.orchestrator().engine).toBe('codex')
})

it('rotates at reported context capacity and seeds fresh sessions while keeping ordinary native continuation lean', async () => {
  const { conversation } = await setup()
  let count = 0
  const adapter = new FakeAdapter({
    reply: () => {
      count++
      return {
        output: 'Answer',
        error: null,
        nativeSessionId: `session-${count}`,
        context: { used: count === 2 ? 85 : 10, limit: 100 },
      }
    },
  })
  let instructions = 'Use focused tests'
  const loop = new OrchestratorLoop({
    conversation,
    cwd: '/work',
    systemPrompt: async () => 'Orchestrator prompt',
    mcp: { url: '', token: '' },
    timeoutMs: 1000,
    log: silentLog,
    seed: () => 'Preserved task plan and feedback',
    instructions: () => instructions,
    adapters: adapter,
  })
  for (const id of ['one', 'two', 'three']) {
    if (id === 'two') instructions = 'Preserve the existing URL'
    conversation.receive(userMessage(id, id))
    loop.wake()
    await loop.idle()
  }
  expect(adapter.records[0]).toMatchObject({ resumeSessionId: null, loaded: false })
  expect(adapter.records[0]?.prompts[0]).toContain('Preserved task plan and feedback')
  expect(adapter.records[1]).toMatchObject({ resumeSessionId: 'session-1', loaded: true })
  expect(adapter.records[1]?.prompts[0]).not.toContain('Preserved task plan and feedback')
  expect(adapter.records[1]?.prompts[0]).toContain('Preserve the existing URL')
  expect(adapter.records[2]).toMatchObject({ resumeSessionId: null, loaded: false })
  expect(adapter.records[2]?.prompts[0]).toContain('Preserved task plan and feedback')
})

it('seeds fresh context when loadSession falls back to a new session', async () => {
  const { conversation } = await setup()
  const adapter = new FakeAdapter({
    loadFails: true,
    reply: () => ({ output: 'Answer', error: null, nativeSessionId: 'fresh-session' }),
  })
  const loop = new OrchestratorLoop({
    conversation,
    cwd: '/work',
    systemPrompt: async () => 'Orchestrator prompt',
    mcp: { url: '', token: '' },
    timeoutMs: 1000,
    log: silentLog,
    seed: () => 'Preserved task plan',
    adapters: adapter,
  })
  conversation.receive(userMessage('First', 'one'))
  loop.wake()
  await loop.idle()
  conversation.receive(userMessage('Second', 'two'))
  loop.wake()
  await loop.idle()
  expect(adapter.records[1]).toMatchObject({ resumeSessionId: 'fresh-session', loaded: false })
  expect(adapter.records[1]?.prompts[0]).toContain('Preserved task plan')
})

it('does not spend a model turn when fresh cached engine limits are exhausted', async () => {
  const { conversation } = await setup()
  let calls = 0
  const adapter = new FakeAdapter({
    reply: () => {
      calls++
      return { output: '', error: null, nativeSessionId: null }
    },
  })
  const loop = new OrchestratorLoop({
    conversation,
    cwd: '/work',
    systemPrompt: async () => 'Orchestrator prompt',
    mcp: { url: '', token: '' },
    timeoutMs: 1000,
    log: silentLog,
    available: () => true,
    limits: () => [
      {
        engine: 'claude',
        checkedAt: new Date().toISOString(),
        busy: false,
        error: null,
        limits: [
          { name: '5h', usedPercent: 100, stale: false, observedAt: new Date().toISOString(), resetsAt: '2099-01-01T00:00:00.000Z' },
        ],
      },
    ],
    adapters: adapter,
  })
  conversation.receive(userMessage('Do this', 'one'))
  loop.wake()
  await loop.idle()
  expect(calls).toBe(0)
  expect(conversation.conversation()).toMatchObject([
    { role: 'user', text: 'Do this' },
    {
      role: 'orchestrator',
      turn: { status: 'failed', recovery: { engine: 'claude', resetsAt: '2099-01-01T00:00:00.000Z', suggested: { engine: 'codex' } } },
    },
  ])
})
