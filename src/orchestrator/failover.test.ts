import { join } from 'node:path'

import { expect, it, onTestFinished } from 'vitest'

import type { EngineLimits } from '../contracts/api.js'
import type { Engine } from '../contracts/engines.js'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import type { FakeTurnAnswer } from '../testing/fake-adapter.js'
import { silentLog, temporaryHome } from '../testing/harness.js'
import { OrchestratorLoop } from './loop.js'
import { ConversationStore, userMessage } from './store.js'

const LIMIT_TEXT = "You've hit your usage limit. Try again later."
const limited = (): FakeTurnAnswer => ({ output: '', error: LIMIT_TEXT })
const done = (): FakeTurnAnswer => ({ output: 'Done', error: null, nativeSessionId: 'native' })

const reading = (engine: Engine, usedPercent: number): EngineLimits => ({
  engine,
  checkedAt: new Date().toISOString(),
  busy: false,
  error: null,
  limits: [{ name: '5h', usedPercent, stale: false, observedAt: new Date().toISOString(), resetsAt: '2099-01-01T00:00:00.000Z' }],
})

async function setup(reply: (engine: Engine, text: string) => FakeTurnAnswer, limits: EngineLimits[] = []) {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const conversation = new ConversationStore(database)
  const adapter = new FakeAdapter({ reply: (text, record) => reply(record.options.engine, text) })
  const loop = new OrchestratorLoop({
    conversation,
    adapters: adapter,
    mcp: { url: '', token: '' },
    cwd: '/work',
    systemPrompt: async () => 'Orchestrator prompt',
    timeoutMs: 1000,
    log: silentLog,
    seed: () => 'SEED',
    available: () => true,
    limits: () => limits,
  })
  const send = async (text: string, id: string) => {
    conversation.receive(userMessage(text, id))
    loop.wake()
    await loop.idle()
  }
  const engines = () => adapter.records.map(record => record.options.engine)
  return { conversation, adapter, send, engines }
}

it('fails over before the turn when the engine is exhausted, to the engine with the most headroom', async () => {
  const { conversation, adapter, send, engines } = await setup(done, [reading('codex', 100), reading('claude', 80), reading('agy', 20)])
  conversation.configure({ engine: 'codex', model: null, effort: null })
  await send('Hello', 'a')
  expect(engines()).toEqual(['agy'])
  expect(adapter.records[0]).toMatchObject({ loaded: false, resumeSessionId: null })
  expect(adapter.records[0]?.prompts[0]).toContain('SEED')
  expect(adapter.records[0]?.prompts[0]).toContain('Hello')
  expect(adapter.records[0]?.prompts[0]).not.toContain('usage limit')
  expect(conversation.orchestrator()).toMatchObject({ engine: 'agy', model: null, effort: null })
  expect(conversation.conversation()).toMatchObject([
    { role: 'user', text: 'Hello' },
    { role: 'orchestrator', turn: { engine: 'codex', status: 'cancelled', error: null } },
    { role: 'orchestrator', turn: { engine: 'agy', status: 'completed', output: 'Done' } },
  ])
  const note = conversation.conversation()[1]
  expect(note?.role === 'orchestrator' ? note.turn.output : null).toMatch(/^Switched from Codex to Antigravity \(Codex limit resets /)
})

it('breaks headroom ties in favor of codex, then claude, then agy', async () => {
  const { conversation, engines, send } = await setup(done, [reading('agy', 100), reading('claude', 50), reading('codex', 50)])
  conversation.configure({ engine: 'agy', model: null, effort: null })
  await send('Hello', 'a')
  expect(engines()).toEqual(['codex'])
})

it('runs the turn on claude despite a cached spent reading, since claude cannot be re-read for free', async () => {
  const { conversation, send, engines } = await setup(done, [reading('claude', 100), reading('codex', 10)])
  await send('Hello', 'a')
  expect(engines()).toEqual(['claude'])
  expect(conversation.orchestrator().engine).toBe('claude')
  expect(conversation.conversation().at(-1)).toMatchObject({ turn: { engine: 'claude', status: 'completed', output: 'Done' } })
})

it('still fails over from claude when its turn returns a real limit error', async () => {
  const { send, engines } = await setup(
    engine => (engine === 'claude' ? limited() : done()),
    [reading('claude', 100), reading('codex', 10)],
  )
  await send('Hello', 'a')
  expect(engines()).toEqual(['claude', 'codex'])
})

it.each([
  ['codex', { output: LIMIT_TEXT, error: 'Internal error' }, 'claude'],
  ['claude', { output: '', error: "You've hit your 5-hour limit" }, 'codex'],
] as const)('fails over mid-turn from %s with an interrupted-turn note and stays on the fallback', async (from, failure, to) => {
  const { conversation, adapter, send, engines } = await setup(
    engine => (engine === from ? failure : done()),
    [reading(from, 10), reading(to, 10)],
  )
  conversation.configure({ engine: from, model: null, effort: null })
  await send('Hello', 'a')
  expect(engines()).toEqual([from, to])
  expect(adapter.records[1]?.prompts[0]).toContain('SEED')
  expect(adapter.records[1]?.prompts[0]).toContain('Hello')
  expect(adapter.records[1]?.prompts[0]).toContain('hit its usage limit partway')
  expect(conversation.orchestrator().engine).toBe(to)
  expect(conversation.conversation().at(-1)).toMatchObject({ turn: { engine: to, status: 'completed' } })

  await send('Again', 'b')
  expect(engines()).toEqual([from, to, to])
  expect(adapter.records[2]?.prompts[0]).not.toContain('partway')
})

it('stops cleanly once every engine has been tried', async () => {
  const { conversation, send, engines } = await setup(limited)
  await send('Hello', 'a')
  expect(engines()).toEqual(['claude', 'codex', 'agy'])
  const last = conversation.conversation().at(-1)
  expect(last).toMatchObject({ turn: { engine: 'agy', status: 'failed', retried: false, recovery: { engine: 'agy', suggested: null } } })
  expect(conversation.beginTurn()).toBeNull()
  expect(conversation.orchestrator().engine).toBe('agy')
})

it('keeps the failed turn and its messages when no fallback engine is available', async () => {
  const { conversation, send, engines } = await setup(limited)
  await send('Hello', 'a')
  conversation.receive(userMessage('Later', 'b'))
  expect(engines()).toHaveLength(3)
  expect(conversation.beginTurn()?.items.map(item => item.source)).toEqual(['user:b'])
})

it('does not fail over for a failure that is not a usage limit', async () => {
  const { conversation, send, engines } = await setup(() => ({ output: '', error: 'File not found' }))
  await send('Hello', 'a')
  expect(engines()).toEqual(['claude'])
  expect(conversation.orchestrator().engine).toBe('claude')
  expect(conversation.conversation().at(-1)).toMatchObject({ turn: { status: 'failed', error: 'File not found', recovery: null } })
})

it('does not read the output of a completed turn as a usage limit', async () => {
  const { send, engines } = await setup(() => ({ output: LIMIT_TEXT, error: null, nativeSessionId: 'native' }))
  await send('Explain limits', 'a')
  expect(engines()).toEqual(['claude'])
})
