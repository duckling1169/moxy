import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import type { EngineLimits, ModelChoice } from '../contracts/api.js'
import type { LearnTurn } from '../contracts/learn.js'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { LEARN_ALLOWED_TOOLS, LEARN_DISALLOWED_TOOLS } from '../engines/adapters/adapter.js'
import { LEARN_SESSION_PREFIX } from '../engines/adapters/registry.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import type { FakeTurnAnswer } from '../testing/fake-adapter.js'
import { silentLog, temporaryHome } from '../testing/harness.js'
import { LearnService, MAX_LEARN_SESSION_TURNS } from './service.js'
import { LearnStore } from './store.js'

const OBJECTIVES = [
  { label: 'Explain wave-particle duality', passBar: 'Describes interference and photoelectric evidence in own words.' },
  { label: 'Apply the uncertainty principle', passBar: 'Computes conjugate spread bounds on an unseen example.' },
  { label: 'Interpret wavefunctions', passBar: 'Relates Born probability density to measurement outcomes.' },
]

async function setup() {
  const home = await temporaryHome()
  const database = Database.open(join(home, 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const store = new LearnStore(database)
  const adapter = new FakeAdapter()
  let choice: ModelChoice = { engine: 'claude', model: 'sonnet', effort: 'medium' }
  let currentLimits: EngineLimits[] = []
  const ended: LearnTurn[] = []
  const learn = new LearnService({
    store,
    adapters: adapter,
    mcp: { url: 'http://127.0.0.1:18797/mcp/learn', token: 'learn-token' },
    cwd: join(home, 'learn-workspace'),
    modelChoice: () => choice,
    configureModel: next => {
      choice = next
    },
    timeoutMs: 1000,
    log: silentLog,
    limits: () => currentLimits,
    available: () => true,
    onTurnEnded: turn => ended.push(turn),
  })
  const reply = (answer: FakeTurnAnswer, index = -1) => {
    const record = adapter.records.at(index)
    if (!record) throw new Error('Expected session record')
    adapter.answer(record.key, answer)
  }
  return {
    store,
    adapter,
    learn,
    ended,
    reply,
    getChoice: () => choice,
    setChoice: (next: ModelChoice) => {
      choice = next
    },
    setLimits: (next: EngineLimits[]) => {
      currentLimits = next
    },
  }
}

describe('LearnService', () => {
  it('runs Home and Topic turns with scoped MCP URLs, web search allowed tools, and separate concurrency per scope', async () => {
    const { learn, adapter, reply, ended } = await setup()
    const quantum = learn.createTopic({ id: 'quantum', title: 'Quantum Mechanics', parents: ['science'] })
    learn.setObjectives(quantum.id, OBJECTIVES)

    const homePost = learn.sendMessage('home', { text: 'Help me map physics', id: 'h1' })
    expect(homePost.received).toBe(true)
    expect(learn.sendMessage('home', { text: 'Help me map physics', id: 'h1' }).received).toBe(false)
    expect(() => learn.sendMessage('home', { text: 'Second while running', id: 'h2' })).toThrow('already in progress')

    const topicPost = learn.sendMessage('topic:quantum', { text: 'Let us start wavefunctions', id: 'q1' })
    expect(topicPost.received).toBe(true)

    await adapter.promptCount(2)
    const [homeRecord, topicRecord] = adapter.records
    expect(homeRecord?.options).toMatchObject({
      engine: 'claude',
      model: 'sonnet',
      effort: 'medium',
      mcp: { url: 'http://127.0.0.1:18797/mcp/learn/home', token: 'learn-token' },
      allowedTools: ['mcp__moxy', ...LEARN_ALLOWED_TOOLS],
      disallowedTools: LEARN_DISALLOWED_TOOLS,
      sessionKey: `${LEARN_SESSION_PREFIX}${homePost.turn.id}`,
    })
    expect(homeRecord?.options.systemPrompt).toContain('knowledge map from Home chat')
    expect(topicRecord?.options).toMatchObject({
      mcp: { url: 'http://127.0.0.1:18797/mcp/learn/topic/quantum', token: 'learn-token' },
      sessionKey: `${LEARN_SESSION_PREFIX}${topicPost.turn.id}`,
    })
    expect(topicRecord?.options.systemPrompt).toContain('Socratic tutor for the topic "Quantum Mechanics"')
    expect(topicRecord?.options.systemPrompt).toContain('Explain wave-particle duality')

    reply({ output: 'Mapped under Science.', error: null, nativeSessionId: 'native-home-1' }, 0)
    const math = String.raw`What happens when \(\text{path difference} \approx \frac{\lambda}{2}\)?`
    reply({ output: math, error: null, nativeSessionId: 'native-q-1' }, 1)
    await learn.idle()

    expect(ended).toHaveLength(2)
    expect(learn.chat('home').running).toBe(false)
    expect(learn.chat('topic:quantum').running).toBe(false)
    const answer = learn.chat('topic:quantum').entries.find(entry => entry.role === 'orchestrator')
    expect(answer?.turn.output).toBe(math)
  })

  it('resumes native sessions and resets with handoff context on model change or after 20 turns', async () => {
    const { learn, store, adapter, reply, setChoice } = await setup()
    const rust = learn.createTopic({
      id: 'rust',
      title: 'Rust Ownership',
      parents: ['computing-information'],
      notes: 'Watch move semantics',
    })
    learn.setObjectives(rust.id, OBJECTIVES)

    learn.sendMessage('topic:rust', { text: 'First question', id: 'r1' })
    await adapter.promptCount(1)
    expect(adapter.records[0]?.resumeSessionId).toBeNull()
    expect(adapter.records[0]?.prompts[0]).toContain('Historical context for a fresh tutor session')
    reply({ output: 'First answer', error: null, nativeSessionId: 'native-rust-1' })
    await learn.settled('topic:rust')

    learn.sendMessage('topic:rust', { text: 'Follow-up on same model', id: 'r2' })
    await adapter.promptCount(2)
    expect(adapter.records[1]?.resumeSessionId).toBe('native-rust-1')
    expect(adapter.records[1]?.loaded).toBe(true)
    expect(adapter.records[1]?.prompts[0]).toBe('Follow-up on same model')
    reply({ output: 'Second answer', error: null, nativeSessionId: 'native-rust-1' })
    await learn.settled('topic:rust')
    expect(store.session('topic:rust')?.sessionTurns).toBe(2)

    setChoice({ engine: 'codex', model: 'gpt-5', effort: 'high' })
    learn.sendMessage('topic:rust', { text: 'Switched to Codex', id: 'r3' })
    await adapter.promptCount(3)
    expect(adapter.records[2]?.resumeSessionId).toBeNull()
    expect(adapter.records[2]?.options.engine).toBe('codex')
    expect(adapter.records[2]?.prompts[0]).toContain('Watch move semantics')
    expect(adapter.records[2]?.prompts[0]).toContain('First answer')
    expect(adapter.records[2]?.prompts[0]).toContain('Second answer')
    reply({ output: 'Codex answer', error: null, nativeSessionId: 'native-codex-1' })
    await learn.settled('topic:rust')
    expect(store.session('topic:rust')?.sessionTurns).toBe(1)

    store.saveSession('topic:rust', {
      engine: 'codex',
      model: 'gpt-5',
      effort: 'high',
      nativeSessionId: 'native-codex-1',
      sessionTurns: MAX_LEARN_SESSION_TURNS,
    })
    learn.sendMessage('topic:rust', { text: 'Turn 21 rolls over', id: 'r4' })
    await adapter.promptCount(4)
    expect(adapter.records[3]?.resumeSessionId).toBeNull()
    expect(adapter.records[3]?.prompts[0]).toContain('Historical context for a fresh tutor session')
    reply({ output: 'Fresh after 20 turns', error: null, nativeSessionId: 'native-codex-2' })
    await learn.settled('topic:rust')
    expect(store.session('topic:rust')?.sessionTurns).toBe(1)
    expect(store.session('topic:rust')?.nativeSessionId).toBe('native-codex-2')
  })

  it('stops a running turn, resets its session, and starts fresh on the next message', async () => {
    const { learn, store, adapter, reply } = await setup()
    learn.sendMessage('home', { text: 'Start turn', id: 'stop-1' })
    await adapter.promptCount(1)
    expect(await learn.stop('home')).toBe(true)
    await learn.settled('home')
    expect(await learn.stop('home')).toBe(false)

    expect(adapter.records[0]?.cancelled).toBe(true)
    expect(store.turns(null)[0]?.status).toBe('cancelled')
    expect(store.session('home')?.nativeSessionId ?? null).toBeNull()

    learn.sendMessage('home', { text: 'After stop', id: 'stop-2' })
    await adapter.promptCount(2)
    expect(adapter.records[1]?.resumeSessionId).toBeNull()
    reply({ output: 'Recovered.', error: null, nativeSessionId: 'native-after-stop' })
    await learn.settled('home')
  })

  it('attaches recovery suggestions on limit failures, retries failed turns, and reconciles on restart', async () => {
    const { learn, store, adapter, reply, ended, setLimits, getChoice } = await setup()
    setLimits([
      {
        engine: 'claude',
        limits: [
          {
            name: '5h',
            usedPercent: 100,
            resetsAt: '2099-01-01T00:00:00.000Z',
            observedAt: '2026-11-22T00:00:00.000Z',
            stale: false,
          },
        ],
        checkedAt: '2026-11-22T00:00:00.000Z',
        busy: false,
        error: null,
      },
    ])

    const exhaustedTurn = learn.sendMessage('home', { text: 'Blocked by preflight limit', id: 'lim-1' }).turn
    await learn.settled('home')
    expect(adapter.records).toHaveLength(0)
    const failedPreflight = store.turns(null).find(turn => turn.id === exhaustedTurn.id)
    expect(failedPreflight?.status).toBe('failed')
    expect(failedPreflight?.recovery?.suggested?.engine).toBe('codex')
    expect(ended).toHaveLength(1)

    setLimits([])
    const retried = learn.retry('home', exhaustedTurn.id, { engine: 'agy', model: 'gemini-2.5-pro', effort: 'high' })
    expect(getChoice()).toEqual({ engine: 'agy', model: 'gemini-2.5-pro', effort: 'high' })
    expect(retried.engine).toBe('agy')
    await adapter.promptCount(1)
    reply({ output: '', error: '429 rate limit exceeded', nativeSessionId: null })
    await learn.settled('home')

    const failedRuntime = store.turns(null).find(turn => turn.id === retried.id)
    expect(failedRuntime?.status).toBe('failed')
    expect(failedRuntime?.recovery?.engine).toBe('agy')
    expect(() => learn.retry('home', exhaustedTurn.id)).toThrow('already retried')

    learn.sendMessage('home', { text: 'Interrupted by restart', id: 'restart-1' })
    await adapter.promptCount(2)
    adapter.orphanedSessions.add(`${LEARN_SESSION_PREFIX}orphan`)
    const reconciled = await learn.reconcile()
    expect(reconciled.interruptedTurns).toHaveLength(1)
    expect(reconciled.interruptedTurns[0]?.status).toBe('cancelled')
    expect(reconciled.orphanedSessions).toContain(`${LEARN_SESSION_PREFIX}orphan`)
    await learn.idle()
  })
})
