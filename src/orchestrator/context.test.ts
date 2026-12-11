import { describe, expect, it } from 'vitest'

import type { Message, Task } from '../contracts/api.js'
import type { Preference } from '../memory/preferences.js'
import { handoffContext } from './context.js'

const preference = (id: number, body: string, loadOnStartup = true): Preference => ({
  id,
  title: `Pref ${id}`,
  body,
  loadOnStartup,
  createdAt: '2026-11-19T12:00:00Z',
  updatedAt: '2026-11-19T12:00:00Z',
})
const preferences = [preference(1, 'Use focused tests')]
const task = (id: string, update: Partial<Task> = {}): Task => ({
  id,
  title: `Task ${id}`,
  repoRoot: 'C:/repos/moxy',
  status: 'in_progress',
  plan: 'Keep changes focused',
  notes: 'Feedback: fix mobile layout',
  testing: 'Run fake-backed preview',
  revision: null,
  howToTry: null,
  supersededBy: null,
  createdAt: '2026-11-19T12:00:00Z',
  updatedAt: '2026-11-19T12:00:00Z',
  ...update,
})
const user = (id: number, text: string, turn: number | null = id): Message => ({
  role: 'user',
  inboxId: id,
  source: `user:${id}`,
  text,
  orchestratorTurnId: turn,
  at: '2026-11-19T12:00:00Z',
})
const reply = (id: number, output: string): Message => ({
  role: 'orchestrator',
  turn: {
    id,
    engine: 'claude',
    model: 'sonnet',
    effort: 'high',
    status: 'completed',
    output,
    error: null,
    recovery: null,
    startedAt: '2026-11-19T12:00:00Z',
    endedAt: '2026-11-19T12:01:00Z',
    retried: false,
  },
})

describe('handoffContext', () => {
  it('lists open tasks as one-line pointers without plan, notes or testing', () => {
    const context = handoffContext(
      {
        tasks: [task('working'), task('norepo', { repoRoot: null }), task('closed', { status: 'completed', title: 'DONE TASK' })],
        conversation: [],
        preferences,
        notes: [],
      },
      3,
    )
    expect(context).toContain('Open tasks:\nRead a task with task_get before acting on it.\n')
    expect(context).toContain('Task working (in_progress) · moxy · Task working\n')
    expect(context).toContain('Task norepo (in_progress) · (no repo) · Task norepo')
    expect(context).toContain('Use focused tests')
    for (const text of ['Keep changes focused', 'Feedback: fix mobile layout', 'Run fake-backed preview', 'DONE TASK', 'C:/repos'])
      expect(context).not.toContain(text)
  })

  it('caps tasks at 30 and reports the omitted count', () => {
    const tasks = Array.from({ length: 33 }, (_, i) => task(`task-${i}`))
    const context = handoffContext({ tasks, conversation: [], preferences, notes: [] }, 1)
    expect(context).toContain('task-29')
    expect(context).not.toContain('task-30')
    expect(context).toContain('[3 open tasks omitted. Use task_list for the full list.]')
  })

  it('injects startup bodies, then a title-only index of the preferences not loaded', () => {
    const all = [preference(1, 'Use focused tests'), preference(2, 'HIDDEN BODY', false), preference(3, 'Also hidden', false)]
    const context = handoffContext({ tasks: [], conversation: [], preferences: all, notes: [] }, 1)
    expect(context).toContain(
      'User preferences:\n- Use focused tests\nPreferences not loaded (search with preference_search):\n- Pref 2\n- Pref 3\n\nOpen tasks:',
    )
    expect(context).not.toContain('HIDDEN BODY')
    expect(handoffContext({ tasks: [], conversation: [], preferences: [], notes: [] }, 1)).toContain('User preferences:\n(none saved)')
    expect(handoffContext({ tasks: [], conversation: [], preferences, notes: [] }, 1)).not.toContain('not loaded')
  })

  it('caps the index at 40 titles and points to preference_list for the rest', () => {
    const off = Array.from({ length: 43 }, (_, i) => preference(i + 1, `body-${i + 1}`, false))
    const context = handoffContext({ tasks: [], conversation: [], preferences: off, notes: [] }, 1)
    expect(context).toContain('- Pref 40\n[3 more; use preference_list.]')
    expect(context).not.toContain('Pref 41')
    const exact = handoffContext({ tasks: [], conversation: [], preferences: off.slice(0, 40), notes: [] }, 1)
    expect(exact).toContain('- Pref 40')
    expect(exact).not.toContain('more; use')
  })

  it('seeds historical conversation without duplicating the current inbox or queued user input', () => {
    const running = reply(5, 'CURRENT RUNNING OUTPUT')
    if (running.role === 'orchestrator') running.turn.status = 'in_progress'
    const context = handoffContext(
      {
        tasks: [],
        preferences,
        notes: [],
        conversation: [
          user(1, 'Past request'),
          reply(1, 'Past response'),
          user(2, 'CURRENT INPUT', 5),
          running,
          user(3, 'PENDING INPUT', null),
          user(4, 'FUTURE INPUT', 6),
        ],
      },
      5,
    )
    expect(context).toContain('Past request')
    expect(context).toContain('Past response')
    for (const text of ['CURRENT INPUT', 'CURRENT RUNNING OUTPUT', 'PENDING INPUT', 'FUTURE INPUT']) expect(context).not.toContain(text)
    expect(context).toContain('historical context')
    expect(context).toContain('Current inbox')
  })

  it('bounds history and individual messages with explicit clipping notices', () => {
    const tasks = Array.from({ length: 40 }, (_, i) => task(`task-${i}`))
    const conversation = Array.from({ length: 40 }, (_, i) => user(i, `message-${i} ${'text'.repeat(5000)}`, i))
    const context = handoffContext({ tasks, conversation, preferences, notes: [] }, 50)
    expect(context.length).toBeLessThan(40000)
    expect(context).toContain('clipped')
    expect(context).toContain('task_get')
    expect(context).toContain('message-39')
    expect(context).not.toContain('message-0 ')
    expect(context).not.toContain('task-30')
    expect(context).not.toContain('text'.repeat(501))
  })

  it('does not mutate supplied task and conversation records', () => {
    const tasks = [task('one')]
    const conversation = [user(1, 'One'), reply(1, 'Two')]
    const before = JSON.stringify({ tasks, conversation, preferences, notes: [] })
    handoffContext({ tasks, conversation, preferences, notes: [] }, 3)
    expect(JSON.stringify({ tasks, conversation, preferences, notes: [] })).toBe(before)
  })

  it('keeps oversized model labels and task pointers inside the seed budget', () => {
    const historical = reply(1, 'assistant message '.repeat(5000))
    if (historical.role === 'orchestrator') historical.turn.model = 'model'.repeat(20000)
    const context = handoffContext(
      { tasks: [task('oversized', { title: 'title'.repeat(20000) })], conversation: [historical], preferences, notes: [] },
      2,
    )
    expect(context.length).toBeLessThan(40000)
    expect(context).toContain('clipped')
  })

  it('includes the project notes index newest first, clips long lists and shows (none saved) when empty', () => {
    const empty = handoffContext({ tasks: [], conversation: [], preferences, notes: [] }, 1)
    expect(empty).toContain('Project notes:\n(none saved)')

    const listed = handoffContext(
      {
        tasks: [],
        conversation: [],
        preferences,
        notes: [
          { repo: 'C:/repos/newer', updatedAt: '2026-11-19T10:00:00.000Z' },
          { repo: 'C:/repos/older', updatedAt: '2026-11-18T10:00:00.000Z' },
        ],
      },
      1,
    )
    expect(listed).toContain(
      'Project notes:\nC:/repos/newer (updated 2026-11-19T10:00:00.000Z)\nC:/repos/older (updated 2026-11-18T10:00:00.000Z)',
    )

    const many = Array.from({ length: 40 }, (_, i) => ({
      repo: `C:/repos/project-with-a-fairly-long-name-${i}`,
      updatedAt: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T10:00:00.000Z`,
    }))
    const clipped = handoffContext({ tasks: [], conversation: [], preferences, notes: many }, 1)
    const section = clipped.split('Project notes:\n')[1]?.split('\n\nRecent conversation:')[0] ?? ''
    expect(section.length).toBeGreaterThan(0)
    expect(section.length).toBeLessThanOrEqual(1600)
    expect(section).toContain('clipped')
    expect(section).toContain('notes_read')
  })
})
