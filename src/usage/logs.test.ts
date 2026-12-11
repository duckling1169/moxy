import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'

import { temporaryHome } from '../testing/harness.js'
import { claudeLogUsage } from './claude-log.js'
import { codexLogUsage } from './codex-log.js'
import { sessionLogUsage } from './session-log.js'

const window = { from: '2026-12-01T10:00:00.000Z', to: '2026-12-01T10:05:00.000Z' }
const lines = (...entries: unknown[]) => entries.map(entry => JSON.stringify(entry)).join('\n')

function assistant(id: string, timestamp: string, usage: Record<string, number>) {
  return { type: 'assistant', uuid: `${id}-${timestamp}`, timestamp, message: { id, model: 'claude-opus-5-5', usage } }
}

const claudeLog = lines(
  assistant('msg_old', '2026-12-01T09:00:00.000Z', { input_tokens: 9, output_tokens: 9 }),
  assistant('msg_a', '2026-12-01T10:00:10.000Z', {
    input_tokens: 2,
    cache_creation_input_tokens: 1000,
    cache_read_input_tokens: 4000,
    output_tokens: 20,
  }),
  assistant('msg_a', '2026-12-01T10:00:12.000Z', {
    input_tokens: 2,
    cache_creation_input_tokens: 1000,
    cache_read_input_tokens: 4000,
    output_tokens: 300,
  }),
  assistant('msg_a', '2026-12-01T10:00:13.000Z', {
    input_tokens: 2,
    cache_creation_input_tokens: 1000,
    cache_read_input_tokens: 4000,
    output_tokens: 300,
  }),
  { type: 'user', timestamp: '2026-12-01T10:00:20.000Z', message: { role: 'user' } },
  assistant('msg_b', '2026-12-01T10:00:30.000Z', {
    input_tokens: 5,
    cache_creation_input_tokens: 10,
    cache_read_input_tokens: 5000,
    output_tokens: 70,
  }),
  {
    ...assistant('msg_syn', '2026-12-01T10:00:31.000Z', { input_tokens: 0, output_tokens: 0 }),
    message: { id: 'msg_syn', model: '<synthetic>', usage: { input_tokens: 99 } },
  },
  assistant('msg_late', '2026-12-01T11:00:00.000Z', { input_tokens: 7, output_tokens: 7 }),
)

it('counts each Claude message once even when streamed chunks repeat its id', () => {
  expect(claudeLogUsage(claudeLog, window)).toEqual({
    tokens: { calls: 2, input: 7, cacheRead: 9000, cacheWrite: 1010, output: 370 },
    contextUsed: 5015,
    contextSize: null,
    firstContext: 5002,
  })
})

it('rejects a Claude log with no model calls in the turn and one that cannot be parsed', () => {
  expect(() => claudeLogUsage(claudeLog, { from: '2027-01-01T00:00:00.000Z', to: '2027-01-02T00:00:00.000Z' })).toThrow('no model calls')
  expect(() => claudeLogUsage('not json\n{broken', window)).toThrow('could not be parsed')
})

function tokenCount(timestamp: string, total: Record<string, number>, last: Record<string, number>) {
  return {
    type: 'event_msg',
    timestamp,
    payload: { type: 'token_count', info: { total_token_usage: total, last_token_usage: last, model_context_window: 475_000 } },
  }
}

const codexLog = lines(
  { type: 'session_meta', timestamp: '2026-12-01T09:00:00.000Z', payload: {} },
  tokenCount('2026-12-01T09:59:00.000Z', { input_tokens: 100, output_tokens: 10 }, { input_tokens: 100, output_tokens: 10 }),
  tokenCount(
    '2026-12-01T10:00:10.000Z',
    { input_tokens: 1100, cached_input_tokens: 600, output_tokens: 60 },
    { input_tokens: 1000, cached_input_tokens: 600, cache_write_input_tokens: 100, output_tokens: 50, reasoning_output_tokens: 20 },
  ),
  tokenCount(
    '2026-12-01T10:00:11.000Z',
    { input_tokens: 1100, cached_input_tokens: 600, output_tokens: 60 },
    { input_tokens: 1000, cached_input_tokens: 600, cache_write_input_tokens: 100, output_tokens: 50, reasoning_output_tokens: 20 },
  ),
  tokenCount(
    '2026-12-01T10:01:00.000Z',
    { input_tokens: 3100, cached_input_tokens: 2100, output_tokens: 90 },
    { input_tokens: 2000, cached_input_tokens: 1500, output_tokens: 30 },
  ),
  { type: 'event_msg', timestamp: '2026-12-01T10:01:01.000Z', payload: { type: 'token_count', info: null } },
)

it('sums Codex last-call usage inside the turn and skips repeated token counts', () => {
  expect(codexLogUsage(codexLog, window)).toEqual({
    tokens: { calls: 2, input: 800, cacheRead: 2100, cacheWrite: 100, output: 80 },
    contextUsed: 2000,
    contextSize: 475_000,
    firstContext: 1000,
  })
})

it('orders Codex calls by time when reading first and final context', () => {
  const late = tokenCount('2026-12-01T10:00:30.000Z', { input_tokens: 5000 }, { input_tokens: 4000, output_tokens: 1 })
  const early = tokenCount('2026-12-01T10:00:05.000Z', { input_tokens: 1000 }, { input_tokens: 900, output_tokens: 1 })
  expect(codexLogUsage(lines(late, early), window)).toMatchObject({ firstContext: 900, contextUsed: 4000 })
})

it('finds session logs under the home folder and fails soft', async () => {
  const home = await temporaryHome()
  const cwd = join(home, 'work tree')
  const folder = join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'claude-session.jsonl'), claudeLog)
  const day = join(home, '.codex', 'sessions', '2026', '12', '01')
  await mkdir(day, { recursive: true })
  await writeFile(join(day, 'rollout-2026-12-01T10-00-00-codex-session.jsonl'), codexLog)

  const claude = await sessionLogUsage({ engine: 'claude', nativeSessionId: 'claude-session', cwd, window, home })
  expect(claude).toMatchObject({ warning: null, usage: { tokens: { calls: 2 } } })
  const codex = await sessionLogUsage({ engine: 'codex', nativeSessionId: 'codex-session', cwd, window, home })
  expect(codex).toMatchObject({ warning: null, usage: { tokens: { calls: 2 } } })
  expect(await sessionLogUsage({ engine: 'codex', nativeSessionId: 'missing', cwd, window, home })).toEqual({
    usage: null,
    warning: 'token usage unavailable: no Codex session log was found for this session',
  })
  expect((await sessionLogUsage({ engine: 'claude', nativeSessionId: 'missing', cwd, window, home })).warning).toContain(
    'token usage unavailable',
  )
  expect(await sessionLogUsage({ engine: 'agy', nativeSessionId: 'any', cwd, window, home })).toEqual({ usage: null, warning: null })
})
