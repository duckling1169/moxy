import { expect, it } from 'vitest'

import { FakeAdapter } from '../testing/fake-adapter.js'
import { silentLog } from '../testing/harness.js'
import { UsageRecorder } from '../usage/recorder.js'
import { UsageStore } from '../usage/store.js'
import { OrchestratorLoop } from './loop.js'
import { begin, measured, open, turn } from './rotation-fixtures.js'
import type { ConversationStore } from './store.js'
import { userMessage } from './store.js'

const rotations = (database: Awaited<ReturnType<typeof open>>['database']) =>
  database
    .prepare(
      'SELECT reason, engine, session_id, next_session_id, context_used, context_unit, context_tokens, threshold FROM rotation_events ORDER BY id',
    )
    .all()

function loopFor(setup: Awaited<ReturnType<typeof open>>, adapter: FakeAdapter) {
  return new OrchestratorLoop({
    conversation: setup.conversation,
    cwd: setup.home,
    systemPrompt: async () => 'Orchestrator prompt',
    mcp: { url: '', token: '' },
    timeoutMs: 1000,
    log: silentLog,
    adapters: adapter,
    usage: new UsageRecorder(new UsageStore(setup.database), setup.home),
  })
}

async function run(loop: OrchestratorLoop, conversation: ConversationStore, id: string) {
  conversation.receive(userMessage(id, id))
  loop.wake()
  await loop.idle()
}

it('labels a Claude context-window rotation as percent and keeps measured tokens separately', async () => {
  const { conversation, database } = await open()
  turn(conversation, 'one', { ...measured(100_000, 300_000), context: { used: 50, limit: 100 } })
  begin(conversation, 'two')
  expect(rotations(database)).toEqual([
    {
      reason: 'context_window',
      engine: 'claude',
      session_id: 'orchestrator:0',
      next_session_id: 'orchestrator:1',
      context_used: 50,
      context_unit: 'percent',
      context_tokens: 300_000,
      threshold: 50,
    },
  ])
})

it('labels non-Claude context-window rotations as tokens', async () => {
  const { conversation, database } = await open()
  conversation.configure({ engine: 'codex', model: null, effort: null })
  turn(conversation, 'one', { context: { used: 600_000, limit: 1_000_000 } })
  begin(conversation, 'two')
  expect(rotations(database)).toMatchObject([
    { reason: 'context_window', context_unit: 'tokens', context_used: 600_000, threshold: 500_000 },
  ])
})

it('records one failover event linked to the session used next', async () => {
  const { conversation, database } = await open()
  turn(conversation, 'one')
  const running = begin(conversation, 'two')
  conversation.failOver(running.turn.id, { engine: 'codex', model: null, effort: null }, 'switched')
  expect(rotations(database)).toMatchObject([
    { reason: 'failover', engine: 'claude', session_id: 'orchestrator:0', next_session_id: 'orchestrator:1' },
  ])
  expect(conversation.orchestrator()).toMatchObject({ engine: 'codex', sessionEpoch: 1 })
  expect(begin(conversation, 'three').turn.id).toBeGreaterThan(running.turn.id)
  expect(conversation.turnEpoch(conversation.runningTurn()?.id ?? 0)).toBe(1)
})

it('gives a turn whose resume failed a distinct audit session and records resume_fallback', async () => {
  const setup = await open()
  const { conversation, database } = setup
  turn(conversation, 'one', measured(10_000, 12_000))
  const adapter = new FakeAdapter({
    loadFails: true,
    reply: async () => ({ output: 'Answer', error: null, nativeSessionId: 'replacement' }),
  })
  await run(loopFor(setup, adapter), conversation, 'two')
  expect(rotations(database)).toMatchObject([
    {
      reason: 'resume_fallback',
      session_id: 'orchestrator:0',
      next_session_id: 'orchestrator:1',
      context_unit: 'tokens',
      context_tokens: 12_000,
    },
  ])
  expect(database.prepare('SELECT session_id, session_state FROM turn_usage').all()).toEqual([
    { session_id: 'orchestrator:1', session_state: 'fresh' },
  ])
  expect(conversation.orchestrator()).toMatchObject({ nativeSessionId: 'replacement', baselineTokens: 10_000, sessionTurns: 2 })
})

it('attributes usage to the session the turn began in when a reset happens during the turn', async () => {
  const setup = await open()
  const { conversation, database } = setup
  const adapter = new FakeAdapter({
    reply: async () => {
      conversation.configure({ engine: 'codex', model: null, effort: null })
      return { output: 'Answer', error: null, nativeSessionId: 'native' }
    },
  })
  await run(loopFor(setup, adapter), conversation, 'one')
  expect(conversation.orchestrator().sessionEpoch).toBe(1)
  expect(database.prepare('SELECT session_id FROM turn_usage').all()).toEqual([{ session_id: 'orchestrator:0' }])
})
