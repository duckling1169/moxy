import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import { silentLog, temporaryHome } from '../testing/harness.js'
import { claudeLogUsage } from '../usage/claude-log.js'
import { UsageRecorder } from '../usage/recorder.js'
import { UsageStore } from '../usage/store.js'
import { OrchestratorLoop } from './loop.js'
import type { OrchestratorTurnEnding } from './store.js'
import { ConversationStore, userMessage } from './store.js'

async function open(name = 'moxy.db') {
  const home = await temporaryHome()
  const path = join(home, name)
  const database = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { home, path, database, conversation: new ConversationStore(database) }
}

function turn(conversation: ConversationStore, id: string, ending: Partial<OrchestratorTurnEnding> = {}) {
  conversation.receive(userMessage(id, id))
  const begun = conversation.beginTurn()
  if (!begun) throw new Error('Expected orchestrator turn')
  conversation.endTurn(begun.turn.id, { status: 'completed', output: 'Done', error: null, nativeSessionId: 'native', ...ending })
  return begun
}

function begin(conversation: ConversationStore, id: string) {
  conversation.receive(userMessage(id, id))
  const begun = conversation.beginTurn()
  if (!begun) throw new Error('Expected orchestrator turn')
  return begun
}

const measured = (first: number | null, last: number | null) => ({ measured: { first, last } })

it('rotates a Claude session only once context reaches four times its first-request baseline', async () => {
  const { conversation } = await open()
  turn(conversation, 'one', measured(23_000, 30_000))
  expect(conversation.orchestrator()).toMatchObject({ baselineTokens: 23_000, contextTokens: 30_000 })
  turn(conversation, 'below', measured(40_000, 91_999))
  expect(conversation.orchestrator().baselineTokens).toBe(23_000)
  expect(begin(conversation, 'next').nativeSessionId).toBe('native')
})

it('rotates at exactly four times the baseline and above it', async () => {
  for (const last of [92_000, 120_000]) {
    const { conversation } = await open()
    turn(conversation, 'one', measured(23_000, 25_000))
    turn(conversation, 'two', measured(25_000, last))
    expect(begin(conversation, 'three').nativeSessionId).toBeNull()
  }
})

it('keeps a Claude session past twenty turns while context stays under the threshold', async () => {
  const { conversation } = await open()
  turn(conversation, 'turn-1', measured(20_000, 25_000))
  for (let count = 2; count <= 30; count++) {
    expect(begin(conversation, `begin-${count}`).nativeSessionId).toBe('native')
    const running = conversation.runningTurn()
    conversation.endTurn(running?.id ?? 0, {
      status: 'completed',
      output: 'Done',
      error: null,
      nativeSessionId: 'native',
      ...measured(25_000 + count * 100, 25_000 + count * 100),
    })
  }
  expect(conversation.orchestrator().sessionTurns).toBe(30)
})

it('uses the 50% window safety net for Claude even below four times the baseline', async () => {
  const { conversation } = await open()
  turn(conversation, 'one', { ...measured(300_000, 300_000), context: { used: 499, limit: 1000 } })
  expect(begin(conversation, 'two').nativeSessionId).toBe('native')
  conversation.endTurn(conversation.runningTurn()?.id ?? 0, {
    status: 'completed',
    output: 'Done',
    error: null,
    nativeSessionId: 'native',
    ...measured(null, 300_000),
    context: { used: 500, limit: 1000 },
  })
  expect(begin(conversation, 'three').nativeSessionId).toBeNull()
})

it('never derives a baseline from a later turn or from missing and invalid readings', async () => {
  for (const bad of [null, 0, -5, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
    const { conversation } = await open()
    turn(conversation, 'one', measured(bad, 50_000))
    expect(conversation.orchestrator().baselineTokens).toBeNull()
    turn(conversation, 'two', measured(30_000, 60_000))
    expect(conversation.orchestrator().baselineTokens).toBeNull()
    expect(conversation.orchestrator().contextTokens).toBe(60_000)
  }
})

it('falls back to the 20-turn cap when Claude has no baseline or no current reading', async () => {
  for (const readings of [{}, measured(23_000, null)]) {
    const { conversation } = await open()
    for (let count = 1; count <= 20; count++) {
      expect(begin(conversation, `t-${count}`).nativeSessionId).toBe(count === 1 ? null : 'native')
      conversation.endTurn(conversation.runningTurn()?.id ?? 0, {
        status: 'completed',
        output: 'Done',
        error: null,
        nativeSessionId: 'native',
        ...(count === 1 ? readings : {}),
      })
    }
    expect(begin(conversation, 'after').nativeSessionId).toBeNull()
  }
})

it('resets the baseline on failure, interruption, engine change and model change', async () => {
  const { conversation } = await open()
  const reset = (act: () => void) => {
    turn(conversation, `set-${Math.random()}`, measured(23_000, 30_000))
    expect(conversation.orchestrator().baselineTokens).toBe(23_000)
    act()
    expect(conversation.orchestrator()).toMatchObject({ nativeSessionId: null, baselineTokens: null, contextTokens: null })
  }
  reset(() => {
    const running = begin(conversation, 'fail')
    conversation.endTurn(running.turn.id, { status: 'failed', output: null, error: 'boom', nativeSessionId: null })
  })
  reset(() => {
    begin(conversation, 'interrupt')
    conversation.interruptRunningTurn('stop')
  })
  reset(() => conversation.configure({ engine: 'claude', model: 'other', effort: null }))
  reset(() => conversation.configure({ engine: 'codex', model: null, effort: null }))
})

function endMeasured(conversation: ConversationStore, ending: Partial<OrchestratorTurnEnding>) {
  conversation.endTurn(conversation.runningTurn()?.id ?? 0, {
    status: 'completed',
    output: 'Done',
    error: null,
    nativeSessionId: 'native',
    ...ending,
  })
}

it('applies the four-times baseline, 50% window and past-twenty-turn rules to Codex', async () => {
  const { conversation } = await open()
  conversation.configure({ engine: 'codex', model: null, effort: null })
  turn(conversation, 'one', measured(20_000, 25_000))
  for (let count = 2; count <= 30; count++) {
    expect(begin(conversation, `c-${count}`).nativeSessionId).toBe('native')
    endMeasured(conversation, measured(null, 25_000 + count * 100))
  }
  expect(begin(conversation, 'near').nativeSessionId).toBe('native')
  endMeasured(conversation, measured(null, 79_999))
  expect(begin(conversation, 'edge').nativeSessionId).toBe('native')
  endMeasured(conversation, measured(null, 80_000))
  expect(begin(conversation, 'rotated').nativeSessionId).toBeNull()

  const safety = await open()
  safety.conversation.configure({ engine: 'codex', model: null, effort: null })
  turn(safety.conversation, 'one', { ...measured(300_000, 300_000), context: { used: 500, limit: 1000 } })
  expect(begin(safety.conversation, 'two').nativeSessionId).toBeNull()
})

it('keeps the 20-turn fallback for Codex without a valid baseline or reading', async () => {
  for (const readings of [{}, measured(null, 50_000), measured(20_000, null)]) {
    const { conversation } = await open()
    conversation.configure({ engine: 'codex', model: null, effort: null })
    for (let count = 1; count <= 20; count++) {
      expect(begin(conversation, `t-${count}`).nativeSessionId).toBe(count === 1 ? null : 'native')
      endMeasured(conversation, count === 1 ? readings : {})
    }
    expect(begin(conversation, 'after').nativeSessionId).toBeNull()
  }
})

it('rotates agy at 50% of the reported window or after twenty turns, never by baseline', async () => {
  const { conversation } = await open()
  conversation.configure({ engine: 'agy', model: null, effort: null })
  turn(conversation, 'one', { ...measured(1_000, 1_000_000), context: { used: 499, limit: 1000 } })
  expect(conversation.orchestrator().baselineTokens).toBe(1_000)
  expect(begin(conversation, 'two').nativeSessionId).toBe('native')
  endMeasured(conversation, { ...measured(null, 9_000_000), context: { used: 500, limit: 1000 } })
  expect(begin(conversation, 'three').nativeSessionId).toBeNull()

  const capped = await open()
  capped.conversation.configure({ engine: 'agy', model: null, effort: null })
  for (let count = 1; count <= 20; count++) {
    expect(begin(capped.conversation, `a-${count}`).nativeSessionId).toBe(count === 1 ? null : 'native')
    endMeasured(capped.conversation, { ...measured(count === 1 ? 1_000 : null, 1_001), context: { used: 10, limit: 1000 } })
  }
  expect(begin(capped.conversation, 'after').nativeSessionId).toBeNull()
})

it('never carries a baseline between engines', async () => {
  const { conversation } = await open()
  turn(conversation, 'claude', measured(20_000, 25_000))
  conversation.configure({ engine: 'codex', model: null, effort: null })
  expect(conversation.orchestrator()).toMatchObject({ baselineTokens: null, contextTokens: null })
  turn(conversation, 'codex', measured(30_000, 35_000))
  expect(conversation.orchestrator().baselineTokens).toBe(30_000)
})

it('preserves the baseline across a restart and does not invent one for an upgraded session', async () => {
  const home = await temporaryHome()
  const path = join(home, 'moxy.db')
  const first = Database.open(path, MOXY_SCHEMA)
  turn(new ConversationStore(first), 'one', measured(23_000, 40_000))
  first.close()
  const reopened = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => reopened.close())
  const restarted = new ConversationStore(reopened)
  expect(restarted.orchestrator()).toMatchObject({ nativeSessionId: 'native', baselineTokens: 23_000, contextTokens: 40_000 })
  turn(restarted, 'two', measured(25_000, 92_000))
  expect(begin(restarted, 'three').nativeSessionId).toBeNull()

  const legacy = await open('legacy.db')
  turn(legacy.conversation, 'old')
  legacy.database.prepare('UPDATE orchestrator SET session_turns = 7, baseline_tokens = NULL, context_tokens = NULL WHERE id = 1').run()
  turn(legacy.conversation, 'grown', measured(90_000, 95_000))
  expect(legacy.conversation.orchestrator().baselineTokens).toBeNull()
})

it('upgrades a version 12 database in place without a baseline', async () => {
  const home = await temporaryHome()
  const path = join(home, 'moxy.db')
  const old = Database.open(path, { version: 12, statements: MOXY_SCHEMA.statements.slice(0, -3), upgrades: {} })
  old.prepare(`UPDATE orchestrator SET native_session_id = 'live', session_turns = 9 WHERE id = 1`).run()
  old.close()
  const upgraded = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => upgraded.close())
  expect(new ConversationStore(upgraded).orchestrator()).toMatchObject({
    nativeSessionId: 'live',
    sessionTurns: 9,
    baselineTokens: null,
    contextTokens: null,
  })
})

const call = (id: string, at: string, tokens: { input: number; read: number; write: number }) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: at,
    uuid: id,
    message: {
      id,
      model: 'claude',
      usage: {
        input_tokens: tokens.input,
        cache_read_input_tokens: tokens.read,
        cache_creation_input_tokens: tokens.write,
        output_tokens: 3,
      },
    },
  })

it('reads the first and last request context of a turn from the Claude session log', () => {
  const text = [
    call('a', '2026-12-10T10:00:01.000Z', { input: 3, read: 0, write: 23_332 }),
    call('b', '2026-12-10T10:00:05.000Z', { input: 1, read: 23_335, write: 4_000 }),
    call('c', '2026-12-10T10:00:09.000Z', { input: 1, read: 27_335, write: 9_000 }),
  ].join('\n')
  expect(claudeLogUsage(text, { from: '2026-12-10T10:00:00.000Z', to: '2026-12-10T10:01:00.000Z' })).toMatchObject({
    firstContext: 23_335,
    contextUsed: 36_336,
  })
})

it('rotates through the loop from log-measured usage, keeping every pending item and the catch-up seed', async () => {
  const { home, database, conversation } = await open()
  const folder = join(home, '.claude', 'projects', home.replace(/[^a-zA-Z0-9]/g, '-'))
  await mkdir(folder, { recursive: true })
  let count = 0
  const adapter = new FakeAdapter({
    reply: async () => {
      count++
      const session = `session-${count > 2 ? 2 : 1}`
      const size = [20_000, 81_000, 21_000][count - 1] ?? 21_000
      const at = new Date().toISOString()
      const lines = [call(`m${count}`, at, { input: 0, read: size - 100, write: 100 })]
      await writeFile(join(folder, `${session}.jsonl`), lines.join('\n'))
      return { output: 'Answer', error: null, nativeSessionId: session }
    },
  })
  const loop = new OrchestratorLoop({
    conversation,
    cwd: home,
    systemPrompt: async () => 'Orchestrator prompt',
    mcp: { url: '', token: '' },
    timeoutMs: 1000,
    log: silentLog,
    seed: () => 'Preserved task plan and feedback',
    instructions: () => 'Preserve instructions',
    adapters: adapter,
    usage: new UsageRecorder(new UsageStore(database), home),
  })
  for (const id of ['one', 'two']) {
    conversation.receive(userMessage(id, id))
    loop.wake()
    await loop.idle()
  }
  expect(conversation.orchestrator()).toMatchObject({ nativeSessionId: 'session-1', baselineTokens: 20_000, contextTokens: 81_000 })
  conversation.receive(userMessage('queued-a', 'queued-a'))
  conversation.receive(userMessage('queued-b', 'queued-b'))
  loop.wake()
  await loop.idle()
  expect(count).toBe(3)
  expect(adapter.records[0]).toMatchObject({ resumeSessionId: null })
  expect(adapter.records[1]).toMatchObject({ resumeSessionId: 'session-1', loaded: true })
  expect(adapter.records[1]?.prompts[0]).not.toContain('Preserved task plan and feedback')
  expect(adapter.records[2]).toMatchObject({ resumeSessionId: null, loaded: false })
  const rotated = adapter.records[2]?.prompts[0] ?? ''
  expect(rotated).toContain('Preserved task plan and feedback')
  expect(rotated).toContain('Preserve instructions')
  expect(rotated).toContain('queued-a')
  expect(rotated).toContain('queued-b')
  expect(rotated.match(/queued-a/g)).toHaveLength(1)
  expect(conversation.orchestrator()).toMatchObject({ nativeSessionId: 'session-2', baselineTokens: 21_000, sessionTurns: 1 })
  expect(database.prepare('SELECT COUNT(*) AS n FROM inbox WHERE orchestrator_turn_id IS NULL').get()).toEqual({ n: 0 })
})
