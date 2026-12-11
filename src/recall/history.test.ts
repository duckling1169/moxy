import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { ConversationHistory } from './history.js'

async function setup() {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { database, history: new ConversationHistory(database) }
}

function addUser(database: Database, entry: { id: number; text: string; at: string; kind?: string }) {
  const kind = entry.kind ?? 'user_message'
  database
    .prepare('INSERT INTO inbox (id, source, kind, body, received_at) VALUES (?, ?, ?, ?, ?)')
    .run(entry.id, `${kind}:${entry.id}`, kind, JSON.stringify({ text: entry.text }), entry.at)
}

function addTurn(
  database: Database,
  entry: { id: number; output: string | null; at: string; status?: 'completed' | 'in_progress' | 'failed' },
) {
  const status = entry.status ?? 'completed'
  database
    .prepare(`INSERT INTO orchestrator_turns (id, engine, status, output, started_at, ended_at) VALUES (?, 'claude', ?, ?, ?, ?)`)
    .run(entry.id, status, entry.output, entry.at, status === 'in_progress' ? null : entry.at)
}

describe('ConversationHistory', () => {
  it('searches across both roles with AND words, case-insensitivity, literal % and _, date bounds and limits', async () => {
    const { database, history } = await setup()
    addUser(database, { id: 1, text: 'Alpha beta 100% pass_rate', at: '2026-11-18T10:00:00.000Z' })
    addTurn(database, { id: 1, output: 'Confirmed ALPHA and BETA in build', at: '2026-11-18T10:05:00.000Z' })
    addUser(database, { id: 2, text: 'Only alpha here', at: '2026-11-19T09:00:00.000Z' })
    addTurn(database, { id: 2, output: 'Alpha beta again on day two', at: '2026-11-19T11:00:00.000Z' })
    addUser(database, { id: 3, text: '1000% passXrate should not match', at: '2026-11-19T12:00:00.000Z' })
    database
      .prepare('INSERT INTO inbox (id, source, kind, body, received_at) VALUES (?, ?, ?, ?, ?)')
      .run(
        4,
        'worker:w1:1',
        'worker_turn_ended',
        JSON.stringify({ text: 'alpha beta worker event', output: 'alpha beta' }),
        '2026-11-19T13:00:00.000Z',
      )
    database
      .prepare('INSERT INTO inbox (id, source, kind, body, received_at) VALUES (?, ?, ?, ?, ?)')
      .run(5, 'follow:1', 'follow_up', JSON.stringify({ prompt: 'alpha beta follow up' }), '2026-11-19T13:05:00.000Z')
    addTurn(database, { id: 3, output: 'alpha beta running turn', at: '2026-11-19T14:00:00.000Z', status: 'in_progress' })

    const all = history.search({ words: 'alpha  BETA' })
    expect(all.map(hit => [hit.ref, hit.role])).toEqual([
      ['orchestrator:2', 'orchestrator'],
      ['orchestrator:1', 'orchestrator'],
      ['user:1', 'user'],
    ])

    expect(history.search({ words: '100% pass_rate' }).map(hit => hit.ref)).toEqual(['user:1'])
    expect(history.search({ words: 'alpha beta', since: '2026-11-19' }).map(hit => hit.ref)).toEqual(['orchestrator:2'])
    expect(history.search({ words: 'alpha beta', until: '2026-11-18' }).map(hit => hit.ref)).toEqual(['orchestrator:1', 'user:1'])
    expect(history.search({ words: 'alpha beta', limit: 2 }).map(hit => hit.ref)).toEqual(['orchestrator:2', 'orchestrator:1'])
  })

  it('centers the snippet around the first match with ellipses when cut', async () => {
    const { database, history } = await setup()
    const long = `${'prefix '.repeat(60)}TARGET_TOKEN${' suffix'.repeat(60)}`
    addUser(database, { id: 1, text: long, at: '2026-11-19T10:00:00.000Z' })

    const [hit] = history.search({ words: 'target_token' })
    expect(hit).toBeDefined()
    if (!hit) throw new Error('Expected history hit')
    expect(hit.snippet).toContain('TARGET_TOKEN')
    expect(hit.snippet.startsWith('…')).toBe(true)
    expect(hit.snippet.endsWith('…')).toBe(true)
    expect(hit.snippet.length).toBeLessThanOrEqual(302)
  })

  it('reads messages around a user or orchestrator ref, handles edges, clips long messages and rejects unknown refs', async () => {
    const { database, history } = await setup()
    addUser(database, { id: 1, text: 'First user', at: '2026-11-19T10:00:00.000Z' })
    addTurn(database, { id: 1, output: 'First orchestrator', at: '2026-11-19T10:01:00.000Z' })
    addUser(database, { id: 2, text: 'Second user', at: '2026-11-19T10:02:00.000Z' })
    addTurn(database, { id: 2, output: 'x'.repeat(5000), at: '2026-11-19T10:03:00.000Z' })
    addUser(database, { id: 3, text: 'Third user', at: '2026-11-19T10:04:00.000Z' })

    const around = history.read({ ref: 'orchestrator:1', around: 1 })
    expect(around.map(entry => [entry.ref, entry.role, entry.text])).toEqual([
      ['user:1', 'user', 'First user'],
      ['orchestrator:1', 'orchestrator', 'First orchestrator'],
      ['user:2', 'user', 'Second user'],
    ])

    const atStart = history.read({ ref: 'user:1', around: 2 })
    expect(atStart.map(entry => entry.ref)).toEqual(['user:1', 'orchestrator:1', 'user:2'])

    const atEnd = history.read({ ref: 'user:3', around: 1 })
    expect(atEnd.map(entry => entry.ref)).toEqual(['orchestrator:2', 'user:3'])
    expect(atEnd[0]?.text).toBe(`${'x'.repeat(4000)}… [continues: offset 4000 of 5000 chars]`)

    expect(() => history.read({ ref: 'user:999' })).toThrow('unknown')
    expect(() => history.read({ ref: 'invalid' })).toThrow('unknown')
  })

  it('pages the target from a character offset, with a continues hint until the end and errors past the end', async () => {
    const { database, history } = await setup()
    addTurn(database, { id: 1, output: `${'a'.repeat(4000)}${'b'.repeat(4000)}tail`, at: '2026-11-19T10:00:00.000Z' })

    const first = history.read({ ref: 'orchestrator:1', around: 0 })
    expect(first[0]?.text).toBe(`${'a'.repeat(4000)}… [continues: offset 4000 of 8004 chars]`)

    const second = history.read({ ref: 'orchestrator:1', around: 0, offset: 4000 })
    expect(second[0]?.text).toBe(`${'b'.repeat(4000)}… [continues: offset 8000 of 8004 chars]`)

    const last = history.read({ ref: 'orchestrator:1', around: 0, offset: 8000 })
    expect(last[0]?.text).toBe('tail')

    expect(() => history.read({ ref: 'orchestrator:1', around: 0, offset: 8005 })).toThrow(
      'offset 8005 is past the end of orchestrator:1 (8004 chars)',
    )
    expect(() => history.read({ ref: 'orchestrator:1', around: 0, offset: -1 })).toThrow('offset must be an integer of 0 or more')
    expect(() => history.read({ ref: 'orchestrator:1', around: 0, offset: 1.5 })).toThrow('offset must be an integer of 0 or more')
  })

  it('reads neighbours from their start even when a target offset is given', async () => {
    const { database, history } = await setup()
    addUser(database, { id: 1, text: 'Before', at: '2026-11-19T10:00:00.000Z' })
    addTurn(database, { id: 1, output: 'Target', at: '2026-11-19T10:01:00.000Z' })
    addUser(database, { id: 2, text: 'y'.repeat(4001), at: '2026-11-19T10:02:00.000Z' })

    const read = history.read({ ref: 'orchestrator:1', around: 1, offset: 2 })
    expect(read.map(entry => [entry.ref, entry.text])).toEqual([
      ['user:1', 'Before'],
      ['orchestrator:1', 'rget'],
      ['user:2', `${'y'.repeat(4000)}… [continues: offset 4000 of 4001 chars]`],
    ])
  })
})
