import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import { temporaryHome } from '../testing/harness.js'
import { UsageRecorder } from '../usage/recorder.js'
import { UsageStore } from '../usage/store.js'
import { OrchestratorLoop } from './loop.js'
import { ConversationStore, userMessage } from './store.js'

it('records the usage of an orchestrator turn and logs a warning when the session log is missing', async () => {
  const home = await temporaryHome()
  const database = Database.open(join(home, 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const adapter = new FakeAdapter({
    reply: () => ({
      output: 'Hi',
      nativeSessionId: 'native-1',
      usage: { calls: null, input: 10, cacheRead: 90, cacheWrite: null, output: 5 },
      context: { used: 100, limit: 1000 },
    }),
  })
  const logs: string[] = []
  const conversation = new ConversationStore(database)
  const loop = new OrchestratorLoop({
    conversation,
    adapters: adapter,
    mcp: { url: 'http://127.0.0.1:1/mcp', token: 't' },
    cwd: home,
    systemPrompt: async () => 'prompt',
    timeoutMs: 1000,
    log: line => logs.push(line),
    usage: new UsageRecorder(new UsageStore(database), home),
  })
  conversation.configure({ engine: 'codex', model: null, effort: null })
  conversation.receive(userMessage('Hello', 'one'))
  loop.wake()
  await loop.idle()

  expect(
    database.prepare('SELECT role, worker_id, engine, input_tokens, cache_read_tokens, context_used, context_size FROM turn_usage').all(),
  ).toEqual([
    {
      role: 'orchestrator',
      worker_id: '',
      engine: 'codex',
      input_tokens: 10,
      cache_read_tokens: 90,
      context_used: 100,
      context_size: 1000,
    },
  ])
  expect(logs.some(line => line.includes('token usage unavailable'))).toBe(true)
})
