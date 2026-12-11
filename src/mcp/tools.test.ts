import { mkdir, readFile, writeFile, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

import type { Snapshot, Task, Turn, WorktreeDiff } from '../contracts/api.js'
import { temporaryHome } from '../testing/harness.js'
import { connectMcp } from '../testing/mcp-client.js'
import { startTestMoxy, webCall, webJson } from '../testing/test-moxy.js'
import { WorkerStore } from '../workers/store.js'
import type { NewWorker } from '../workers/store.js'

type Acknowledgement = Pick<Task, 'id' | 'title' | 'status' | 'revision'> & { changed: string[] }
type ToolReplies = {
  image_attach: { id: string; url: string; name: string; mediaType: string; size: number }
  task_create: Acknowledgement
  task_update: Acknowledgement
  task_get: { task: Task; noteRefs: { id: number }[] }
  worker_result: { turns: (Turn & { usage?: string })[]; diff: WorktreeDiff | null; omittedTurns: string | null }
  worker_list: { workers: { id: string }[]; omitted: string | null }
  task_list: Task[]
  usage_list: {
    from: string
    to: string
    totals: { engine: string; role: string; turns: number; input: number | null; line: string | null }[]
  }
}

async function setup() {
  const builtInSkillsRoot = await temporaryHome()
  const moxy = await startTestMoxy({ builtInSkillsRoot })
  const client = await connectMcp(`http://127.0.0.1:${moxy.mcpPort}/mcp`, await readFile(moxy.paths.mcpToken, 'utf8'))
  const call = async <Name extends keyof ToolReplies>(name: Name, args: Record<string, unknown> = {}): Promise<ToolReplies[Name]> => {
    const reply = await client.callTool({ name, arguments: args })
    expect(reply.isError).not.toBe(true)
    const firstText = (reply.content as { text: string }[])[0]?.text
    if (firstText === undefined) throw new Error(`Expected text reply from ${name}`)
    return JSON.parse(firstText) as ToolReplies[Name]
  }
  return { ...moxy, call, client, builtInSkillsRoot, store: new WorkerStore(moxy.database) }
}

const newWorker = (id: string): NewWorker => ({
  id,
  taskId: null,
  title: 'Worker',
  why: 'Why',
  engine: 'codex',
  model: null,
  effort: null,
  folder: '/work',
  cwd: '/work',
  repo: null,
})

it('attaches a local image only to a running reply and serves it after restart', async () => {
  const moxy = await setup()
  const { client, call, paths, conversation, orchestrator } = moxy
  const path = join(paths.home, 'diagram.png')
  const expectError = async (message: string) => {
    const result = await client.callTool({ name: 'image_attach', arguments: { path } })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain(message)
  }
  await expectError('in progress')
  orchestrator.receiveUserMessage('Show diagram', 'diagram')
  const started = conversation.beginTurn()
  await expectError('ENOENT')
  await writeFile(path, 'plain text')
  await expectError('PNG')
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
  await writeFile(path, image)
  const file = await call('image_attach', { path, name: 'Result.png' })
  expect(file).toMatchObject({ name: 'Result.png', mediaType: 'image/png', size: image.length })
  if (!started) throw new Error('Expected a running turn')
  conversation.endTurn(started.turn.id, { status: 'completed', output: null, error: null, nativeSessionId: null })
  const snapshot = await webJson<Snapshot>(webCall(moxy, '/api/state'))
  const entry = snapshot.conversation.find(message => message.role === 'orchestrator')
  expect(entry?.turn.attachments).toMatchObject([{ id: file.id, type: 'image/png' }])
  await moxy.stop()
  await utimes(join(paths.uploads, file.id), new Date(0), new Date(0))
  const restarted = await startTestMoxy({ home: paths.home })
  expect(Buffer.from(await (await webCall(restarted, file.url)).arrayBuffer())).toEqual(image)
})

it('bounds task fields and returns feedback by note reference', async () => {
  const { call, notes } = await setup()
  const long = 'x'.repeat(10000)
  const created = await call('task_create', { title: 'Task', plan: long })
  expect(created).toMatchObject({ title: 'Task', status: 'in_progress', revision: null, changed: ['title', 'plan'] })
  expect(JSON.stringify(created).length).toBeLessThan(500)
  const id = created.id
  const updated = await call('task_update', { task_id: id, testing: long })
  expect(updated.changed).toEqual(['testing'])
  const detail = await call('task_get', { task_id: id })
  for (const field of ['plan', 'testing'] as const) {
    expect(detail.task[field]).toContain('8000 characters omitted')
    expect(detail.task[field]).toContain('full=true')
  }
  const full = await call('task_get', { task_id: id, full: true })
  expect(full.task).toMatchObject({ plan: long, testing: long })
  const completed = await call('task_update', { task_id: id, status: 'completed', how_to_try: long })
  expect(completed).toMatchObject({ id, status: 'completed', revision: null })
  expect(JSON.stringify(completed).length).toBeLessThan(500)
  const reopened = await call('task_update', { task_id: id, status: 'in_progress', feedback: 'Keep going' })
  expect(reopened).toMatchObject({ id, status: 'in_progress', changed: ['status', 'feedback'] })
  expect(reopened).not.toHaveProperty('feedback')
  const after = await call('task_get', { task_id: id, full: true })
  expect(after.task.howToTry).toBe(long)
  expect(after.noteRefs).toHaveLength(1)
  const ref = after.noteRefs[0]
  if (!ref) throw new Error('Expected a feedback note reference')
  expect(JSON.stringify(after)).not.toContain('Keep going')
  expect(notes.read({ id: ref.id }).body).toContain('Keep going')
})

it('caps worker_result text and diff, marks omitted turns and supports full and selected turn retrieval', async () => {
  const { call, workers, store } = await setup()
  const worker = store.create(newWorker('worker'), 'i'.repeat(10000))
  store.endTurn({ workerId: worker.id, number: 1 }, { status: 'completed', output: 'o'.repeat(10000), error: null })
  store.startTurn(worker.id, 'j'.repeat(10000))
  store.endTurn(
    { workerId: worker.id, number: 2 },
    {
      status: 'failed',
      output: 'p'.repeat(10000),
      error: 'e'.repeat(10000),
      diagnostics: {
        stopReason: 'max_tokens',
        toolStepCount: 6,
        toolSteps: Array.from({ length: 6 }, (_, i) => ({ title: String(i), status: 'completed' })),
        warnings: ['warning'],
      },
    },
  )
  const saved = await workers.result(worker.id)
  const readResult = vi
    .spyOn(workers, 'result')
    .mockResolvedValue({ ...saved, diff: { files: [], patch: 'd'.repeat(20000), truncated: false } })
  const result = await call('worker_result', { worker_id: worker.id })
  expect(result.turns).toHaveLength(1)
  expect(result.turns[0]?.diagnostics).toMatchObject({ stopReason: 'max_tokens', toolStepCount: 6, warnings: ['warning'] })
  expect(result.turns[0]?.diagnostics?.toolSteps.map(step => step.title)).toEqual(['1', '2', '3', '4', '5'])
  expect(result.omittedTurns).toContain('1 turn(s) omitted')
  expect(result.omittedTurns).toContain('full=true')
  expect(result.turns[0]?.output).toContain('6000 characters omitted')
  expect(result.turns[0]?.error).toContain('full=true')
  expect(result.diff?.patch).toContain('12000 characters omitted')
  expect(result.diff?.truncated).toBe(true)
  const full = await call('worker_result', { worker_id: worker.id, full: true })
  expect(readResult).toHaveBeenLastCalledWith(worker.id, { diff: true, fullDiff: true })
  expect(full.turns).toEqual(saved.turns)
  expect(full.diff?.patch).toBe('d'.repeat(20000))
  expect((await call('worker_result', { worker_id: worker.id, turn: 1, full: true })).turns).toEqual([saved.turns[0]])
  expect(store.turn({ workerId: worker.id, number: 2 }).output).toBe('p'.repeat(10000))
})

it('pages recent workers with an explicit continuation and an active filter', async () => {
  const { call, store } = await setup()
  for (let n = 0; n < 25; n++) {
    store.create(newWorker(`w${n}`), 'Work')
    if (n !== 24) store.endTurn({ workerId: `w${n}`, number: 1 }, { status: 'completed', output: 'Done', error: null })
  }
  const first = await call('worker_list')
  expect(first.workers).toHaveLength(20)
  expect(first.omitted).toContain('5 worker(s) omitted')
  expect(first.omitted).toContain('offset=20')
  const rest = await call('worker_list', { offset: 20 })
  expect(rest.workers).toHaveLength(5)
  expect(new Set([...first.workers, ...rest.workers].map(worker => worker.id)).size).toBe(25)
  expect((await call('worker_list', { active: true })).workers.map((worker: { id: string }) => worker.id)).toEqual(['w24'])
})

it('reports a usage line per worker turn and totals usage by engine and role', async () => {
  const { call, store, usage } = await setup()
  const worker = store.create(newWorker('used'), 'Go')
  store.endTurn({ workerId: worker.id, number: 1 }, { status: 'completed', output: 'Done', error: null })
  const turn = {
    role: 'worker',
    workerId: worker.id,
    turn: 1,
    engine: 'codex',
    model: null,
    effort: null,
    startedAt: '2026-12-01T10:00:00.000Z',
    endedAt: '2026-12-01T10:05:00.000Z',
  } as const
  usage.record({
    ...turn,
    calls: 14,
    input: 36_000,
    cacheRead: 1_164_000,
    cacheWrite: 0,
    output: 8000,
    contextUsed: 95_000,
    contextSize: 1_000_000,
  })
  usage.record({
    ...turn,
    role: 'orchestrator',
    workerId: null,
    turn: 3,
    engine: 'claude',
    calls: null,
    input: null,
    cacheRead: null,
    cacheWrite: null,
    output: null,
    contextUsed: null,
    contextSize: null,
  })

  expect((await call('worker_result', { worker_id: worker.id })).turns[0]?.usage).toBe(
    'usage: 14 calls · 1.2M in (97% cached) · 8k out · ctx 95k/1M',
  )
  const listed = await call('usage_list', { from: '2026-12-01', to: '2026-12-02' })
  expect(listed.totals.map(total => [total.engine, total.role, total.turns, total.input])).toEqual([
    ['claude', 'orchestrator', 1, null],
    ['codex', 'worker', 1, 36_000],
  ])
  expect(listed.totals[0]?.line).toBeNull()
  expect((await call('usage_list', { from: '2026-12-02', to: '2026-12-03' })).totals).toEqual([])
  const bad = await setup()
  expect((await bad.client.callTool({ name: 'usage_list', arguments: { from: 'soon' } })).isError).toBe(true)
})

it('moxy_restart refuses without a logon task and reports what it waits for otherwise', async () => {
  const { client } = await setup()
  const refused = await client.callTool({ name: 'moxy_restart', arguments: { note: 'resume the audit' } })
  expect(refused.isError).toBe(true)
  const badNote = await client.callTool({ name: 'moxy_restart', arguments: { note: 5 } })
  expect(badNote.isError).toBe(true)
})

async function writeSkill(root: string, name: string, description: string) {
  await mkdir(join(root, name), { recursive: true })
  await writeFile(join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\nBody\n`)
}

it('lists, saves and deletes user skills over built-in ones, and refuses to delete built-in skills', async () => {
  const { client, builtInSkillsRoot, paths } = await setup()
  await writeSkill(builtInSkillsRoot, 'audit', 'Built-in audit')
  await writeSkill(builtInSkillsRoot, 'plan', 'Built-in plan')
  const list = async () =>
    JSON.parse(((await client.callTool({ name: 'skill_list', arguments: {} })).content as { text: string }[])[0]?.text ?? '[]') as {
      source: string
    }[]
  expect(await list()).toEqual([
    { name: 'audit', description: 'Built-in audit', path: join(builtInSkillsRoot, 'audit', 'SKILL.md'), source: 'built-in' },
    { name: 'plan', description: 'Built-in plan', path: join(builtInSkillsRoot, 'plan', 'SKILL.md'), source: 'built-in' },
  ])
  const saved = await client.callTool({
    name: 'skill_save',
    arguments: { name: 'audit', description: 'My audit: v2', body: 'Do it my way' },
  })
  expect(saved.isError).not.toBe(true)
  expect(await list()).toEqual([
    { name: 'audit', description: 'My audit: v2', path: join(paths.skills, 'audit', 'SKILL.md'), source: 'user' },
    { name: 'plan', description: 'Built-in plan', path: join(builtInSkillsRoot, 'plan', 'SKILL.md'), source: 'built-in' },
  ])
  expect(await readFile(join(paths.skills, 'audit', 'SKILL.md'), 'utf8')).toBe(
    '---\nname: audit\ndescription: "My audit: v2"\n---\n\nDo it my way\n',
  )
  const invalid = await client.callTool({ name: 'skill_save', arguments: { name: '../escape', description: 'x', body: 'y' } })
  expect(invalid.isError).toBe(true)
  const refused = await client.callTool({ name: 'skill_delete', arguments: { name: 'plan' } })
  expect(refused.isError).toBe(true)
  expect(JSON.stringify(refused.content)).toContain('built-in')
  expect((await client.callTool({ name: 'skill_delete', arguments: { name: 'audit' } })).isError).not.toBe(true)
  expect((await list()).map(item => item.source)).toEqual(['built-in', 'built-in'])
})

it('accepts the task states, reason, replacement and waiting_on through task_update', async () => {
  const { call, client } = await setup()
  const tool = (await client.listTools()).tools.find(entry => entry.name === 'task_update')
  const properties = tool?.inputSchema.properties as Record<string, { enum?: string[]; description?: string }>
  expect(properties.status?.enum).toEqual(['in_progress', 'on_hold', 'completed', 'dropped'])
  expect(properties.reason?.description).toBe('Why the task is on hold or dropped. Required for on_hold and dropped.')
  expect(properties.replaced_by?.description).toBe('The task that replaces this one. Only with status="dropped".')
  expect(properties.waiting_on).toBeDefined()

  const first = await call('task_create', { title: 'First' })
  const second = await call('task_create', { title: 'Second' })
  const waiting = await call('task_update', { task_id: first.id, waiting_on: 'Your OK' })
  expect(waiting.changed).toEqual(['waitingOn'])
  const missing = await client.callTool({ name: 'task_update', arguments: { task_id: first.id, status: 'on_hold' } })
  expect(missing.isError).toBe(true)
  expect(JSON.stringify(missing.content)).toContain('on_hold needs a reason')
  const held = await call('task_update', { task_id: first.id, status: 'on_hold', reason: 'Parked' })
  expect(held.changed).toEqual(['status', 'statusReason'])
  await call('task_update', { task_id: first.id, status: 'dropped', reason: 'Replaced', replaced_by: second.id })
  const listed = (await call('task_list')).find(task => task.id === first.id)
  expect(listed).toMatchObject({ status: 'dropped', statusReason: 'Replaced', replacedBy: second.id, waitingOn: null })
})
