import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { ENGINES, PLAIN_COMMANDS_RULE } from '../contracts/engines.js'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { ConversationStore } from '../orchestrator/store.js'
import { Worktrees } from '../repos/worktrees.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import { silentLog, temporaryHome, temporaryRepo } from '../testing/harness.js'
import { FOREGROUND_COMMANDS_RULE, sessionName, WORKER_SESSION_OPTIONS, Workers } from './service.js'
import type { WorkersOptions } from './service.js'
import { WorkerStore } from './store.js'

async function setup(options: { isInstalled?: WorkersOptions['isInstalled']; worktrees?: Worktrees } = {}) {
  const home = await temporaryHome()
  const databasePath = join(home, 'moxy.db')
  const protectedFolder = join(home, 'protected')
  const adapter = new FakeAdapter()
  let database = Database.open(databasePath, MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const ended: string[] = []
  const workersOn = (db: Database) =>
    new Workers({
      store: new WorkerStore(db, new ConversationStore(db)),
      adapters: adapter,
      worktrees: options.worktrees ?? new Worktrees(),
      protectedFolders: [protectedFolder],
      isInstalled: options.isInstalled ?? (() => true),
      log: silentLog,
      onTurnEnded: (worker, turn) => ended.push(`${worker.id}:${turn.number}:${turn.status}`),
    })
  return {
    ended,
    home,
    adapter,
    protectedFolder,
    workers: workersOn(database),
    database: () => database,
    conversation: () => new ConversationStore(database),
    store: () => new WorkerStore(database),
    restart: () => {
      database.close()
      database = Database.open(databasePath, MOXY_SCHEMA)
      return workersOn(database)
    },
  }
}

describe('Workers', () => {
  it('starts a worker in a git repo with its own worktree and records the completed turn', async () => {
    const { adapter, workers } = await setup()
    const repo = await temporaryRepo()
    const worker = await workers.start({ folder: repo, engine: 'claude', prompt: '# Add a feature\nDetails follow.', model: 'opus' })

    expect(worker).toMatchObject({ title: 'Add a feature', status: 'in_progress', turnCount: 1 })
    expect(worker.repo?.branch).toMatch(/^moxy\/claude-add-a-feature-[0-9a-f]{8}$/)
    expect(worker.cwd.startsWith(`${repo}-worktrees`)).toBe(true)

    await adapter.turnStarted(sessionName(worker.id))
    expect(adapter.records[0]?.options).toMatchObject({
      cwd: worker.cwd,
      engine: 'claude',
      model: 'opus',
      disallowedTools: ['mcp__moxy'],
    })
    expect(adapter.records[0]?.options.systemPrompt).toContain(PLAIN_COMMANDS_RULE)
    expect(adapter.records[0]?.options.systemPrompt).toContain(FOREGROUND_COMMANDS_RULE)
    await writeFile(join(worker.cwd, 'feature.txt'), 'new\n')
    adapter.answer(sessionName(worker.id), { output: 'Added the feature.', nativeSessionId: 'native-1' })
    await workers.settled(worker.id)

    const result = await workers.result(worker.id, { diff: true })
    expect(result.worker).toMatchObject({ status: 'completed', nativeSessionId: 'native-1' })
    expect(result.turns).toMatchObject([
      { number: 1, model: 'opus', input: '# Add a feature\nDetails follow.', output: 'Added the feature.' },
    ])
    expect(result.facts?.changedFiles).toEqual(['feature.txt'])
    expect(result.diff?.patch).toContain('feature.txt')
    expect(adapter.records[0]?.closed).toBe(true)
  })

  it('records a worktree creation failure in the result and the inbox', async () => {
    const worktrees = new Worktrees()
    worktrees.add = async () => {
      throw new Error('test checkout failed')
    }
    const { workers, conversation } = await setup({ worktrees })
    const folder = await temporaryRepo()
    await expect(workers.start({ folder, engine: 'claude', prompt: 'Change' })).rejects.toThrow('test checkout failed')
    const [worker] = workers.list()
    if (!worker) throw new Error('Expected worker record')
    expect(await workers.result(worker.id, { diff: true })).toMatchObject({
      facts: null,
      diff: null,
      turns: [{ status: 'failed', error: 'could not create the worktree: test checkout failed' }],
    })
    expect(conversation().beginTurn()?.items).toMatchObject([
      { source: `worker:${worker.id}:1`, body: { status: 'failed', error: 'could not create the worktree: test checkout failed' } },
    ])
  })

  it('keeps the completion in the inbox even without a notification callback writing it', async () => {
    const { adapter, workers, home, conversation, restart } = await setup()
    const worker = await workers.start({ folder: home, engine: 'claude', prompt: 'Change' })
    await adapter.turnStarted(sessionName(worker.id))
    adapter.answer(sessionName(worker.id), { output: 'Done' })
    await workers.settled(worker.id)
    restart()
    expect(conversation().beginTurn()?.items).toMatchObject([
      { source: `worker:${worker.id}:1`, body: { status: 'completed', output: 'Done' } },
    ])
  })

  it('keeps a turn in progress if its inbox insert fails', async () => {
    const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
    onTestFinished(() => database.close())
    const store = new WorkerStore(database, {
      receive: () => {
        throw new Error('inbox insert failed')
      },
    })
    const folder = await temporaryHome()
    store.create(
      { id: 'atomic', taskId: null, title: 'Change', engine: 'claude', model: null, effort: null, folder, cwd: folder, repo: null },
      'Change',
    )
    const ref = { workerId: 'atomic', number: 1 }
    expect(() => store.endTurn(ref, { status: 'completed', output: 'Done', error: null })).toThrow('inbox insert failed')
    expect(store.turn(ref)).toMatchObject({ status: 'in_progress', output: null, endedAt: null })
  })

  it.each(ENGINES)('gives a %s worker the same rules and tool limits', async engine => {
    const { adapter, workers } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine, prompt: 'Do the task' })
    await adapter.turnStarted(sessionName(worker.id))
    expect(adapter.records[0]?.options).toMatchObject({ engine, ...WORKER_SESSION_OPTIONS })
    expect(adapter.records[0]?.options.systemPrompt).toContain(FOREGROUND_COMMANDS_RULE)
    expect(adapter.records[0]?.prompts[0]).toBe('Do the task')
    adapter.answer(sessionName(worker.id), { output: 'Done' })
    await workers.settled(worker.id)
  })

  it('starts and resumes agy with a standard worktree branch', async () => {
    const { adapter, workers } = await setup()
    const repo = await temporaryRepo()
    const worker = await workers.start({ folder: repo, engine: 'agy', prompt: 'Read and update the checkout' })
    const name = sessionName(worker.id)
    await adapter.turnStarted(name)
    expect(adapter.records[0]?.options).toMatchObject({ cwd: worker.cwd, engine: 'agy' })
    expect(adapter.records[0]?.prompts[0]).toBe('Read and update the checkout')
    expect(worker.repo?.branch).toBe(`moxy/agy-read-and-update-the-checkout-${worker.id}`)
    adapter.answer(name, { output: 'Done', nativeSessionId: 'agy-native' })
    await workers.settled(worker.id)

    await workers.message(worker.id, 'Continue')
    await adapter.turnStarted(name)
    expect(adapter.records[1]).toMatchObject({ resumeSessionId: 'agy-native', prompts: ['Continue'] })
    adapter.answer(name, { output: 'Done' })
    await workers.settled(worker.id)
  })

  it('reports the current step while running and the changed files', async () => {
    const { adapter, workers } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine: 'claude', prompt: 'Edit the notes' })
    await adapter.turnStarted(sessionName(worker.id))
    adapter.steps.set(sessionName(worker.id), { text: 'Editing notes.md', at: '2026-11-19T10:00:00.000Z' })
    await writeFile(join(worker.cwd, 'notes.md'), 'notes\n')

    expect(await workers.activity(worker.id)).toMatchObject({
      step: { text: 'Editing notes.md', at: '2026-11-19T10:00:00.000Z' },
      changedFiles: ['notes.md'],
    })

    adapter.answer(sessionName(worker.id), { output: 'Done.' })
    await workers.settled(worker.id)
    expect(await workers.activity(worker.id)).toMatchObject({ step: null, changedFiles: ['notes.md'] })
  })

  it('works directly in a folder outside any repo', async () => {
    const { adapter, workers, home } = await setup()
    const folder = join(home, 'notes')
    await mkdir(folder)
    const worker = await workers.start({ folder, engine: 'codex', prompt: 'Tidy the notes' })

    await adapter.turnStarted(sessionName(worker.id))
    expect(worker.repo).toBeNull()
    expect(adapter.records[0]?.options).toMatchObject({ engine: 'codex', cwd: worker.cwd })
    expect((await workers.result(worker.id)).facts).toBeNull()
  })

  it('resumes the native conversation for a follow-up and refuses one while working', async () => {
    const { adapter, workers } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine: 'claude', prompt: 'Start' })
    await adapter.turnStarted(sessionName(worker.id))
    await expect(workers.message(worker.id, 'Too soon')).rejects.toThrow('still finishing')

    adapter.answer(sessionName(worker.id), { output: 'Started.', nativeSessionId: 'native-1' })
    await workers.settled(worker.id)
    await expect(workers.message(worker.id, 'Continue', 'user')).resolves.toMatchObject({ status: 'in_progress', turnCount: 2 })
    await adapter.turnStarted(sessionName(worker.id))
    expect(adapter.records[1]?.resumeSessionId).toBe('native-1')
    adapter.answer(sessionName(worker.id), { output: 'Continued.' })
    await workers.settled(worker.id)
    expect((await workers.result(worker.id)).turns.map(turn => turn.sender)).toEqual(['moxy', 'user'])
  })

  it('stops a running turn and keeps it cancelled', async () => {
    const { adapter, workers } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine: 'claude', prompt: 'Long work' })
    await adapter.turnStarted(sessionName(worker.id))

    expect(await workers.stop(worker.id)).toMatchObject({ status: 'cancelled' })
    await workers.settled(worker.id)
    const result = await workers.result(worker.id)
    expect(result.worker.status).toBe('cancelled')
    expect(result.turns[0]?.error).toBeNull()
    expect(adapter.records[0]?.cancelled).toBe(true)
  })

  it('records a failed turn with its error', async () => {
    const { adapter, workers } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine: 'claude', prompt: 'Work' })
    await adapter.turnStarted(sessionName(worker.id))
    adapter.fail(sessionName(worker.id), new Error('usage limit reached'))
    await workers.settled(worker.id)

    expect((await workers.result(worker.id)).turns[0]).toMatchObject({ status: 'failed', error: 'usage limit reached' })
  })

  it('refuses protected folders, missing folders, empty prompts and engines that are not installed', async () => {
    const { workers, protectedFolder, home } = await setup()
    await mkdir(join(protectedFolder, 'inside'), { recursive: true })
    await expect(workers.start({ folder: join(protectedFolder, 'inside'), engine: 'claude', prompt: 'x' })).rejects.toThrow('protected')
    await expect(workers.start({ folder: join(home, 'missing'), engine: 'claude', prompt: 'x' })).rejects.toThrow('folder not found')
    await expect(workers.start({ folder: home, engine: 'claude', prompt: '  ' })).rejects.toThrow('prompt is required')

    const isInstalled = vi.fn(() => false)
    const { workers: withoutEngines, adapter } = await setup({ isInstalled })
    await expect(withoutEngines.start({ folder: home, engine: 'agy', prompt: 'x' })).rejects.toThrow('Antigravity is not installed')
    expect(isInstalled).toHaveBeenCalledExactlyOnceWith('agy')
    expect(adapter.records).toEqual([])
  })

  it('loads historical workers from removed engines and refuses new turns on them', async () => {
    const { workers, database, home } = await setup()
    database()
      .prepare(
        `INSERT INTO workers (id, task_id, title, engine, model, effort, folder, cwd, repo_root, branch, base, base_commit, created_at)
         VALUES (?, NULL, ?, ?, NULL, NULL, ?, ?, NULL, NULL, NULL, NULL, ?)`,
      )
      .run('legacy01', 'Old worker', 'cursor', home, home, '2026-01-01T00:00:00.000Z')
    database()
      .prepare(
        `INSERT INTO worker_turns (worker_id, number, model, effort, input, output, status, error, started_at, ended_at)
         VALUES (?, 1, NULL, NULL, ?, ?, 'completed', NULL, ?, ?)`,
      )
      .run('legacy01', 'Hello', 'Done', '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z')

    expect(workers.list().map(worker => [worker.id, worker.engine])).toEqual([['legacy01', 'cursor']])
    expect((await workers.result('legacy01')).turns[0]?.output).toBe('Done')
    await expect(workers.message('legacy01', 'Again')).rejects.toThrow('engine "cursor" is no longer supported')
  })
})

describe('Workers.reconcile after a restart', () => {
  it('cancels a turn recorded before its worktree or session existed', async () => {
    const { store, restart, ended } = await setup()
    store().create(
      { id: 'intent01', taskId: null, title: 'Planned', engine: 'claude', model: null, effort: null, folder: '/x', cwd: '/x', repo: null },
      'Do it',
    )

    const workers = restart()
    expect((await workers.reconcile()).interruptedTurns).toEqual([{ workerId: 'intent01', number: 1 }])
    expect((await workers.result('intent01')).turns[0]).toMatchObject({ status: 'cancelled', error: 'Moxy restarted during this turn' })
    expect(ended).toEqual(['intent01:1:cancelled'])
  })

  it('cancels a turn that was running in an adapter and stops its session', async () => {
    const { adapter, workers, restart } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine: 'claude', prompt: 'Work' })
    await adapter.turnStarted(sessionName(worker.id))

    const restarted = restart()
    expect(await restarted.reconcile()).toEqual({ interruptedTurns: [{ workerId: worker.id, number: 1 }], orphanedSessions: [] })
    expect(adapter.activeSessions.has(sessionName(worker.id))).toBe(false)
    expect((await restarted.result(worker.id)).worker.status).toBe('cancelled')
  })

  it('leaves completed turns alone and reports sessions no worker owns', async () => {
    const { adapter, workers, restart } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine: 'claude', prompt: 'Work' })
    await adapter.turnStarted(sessionName(worker.id))
    adapter.answer(sessionName(worker.id), { output: 'Done.' })
    await workers.settled(worker.id)
    adapter.orphanedSessions.add(sessionName('deadbeef'))

    const restarted = restart()
    expect(await restarted.reconcile()).toEqual({ interruptedTurns: [], orphanedSessions: [sessionName('deadbeef')] })
    expect((await restarted.result(worker.id)).worker.status).toBe('completed')
  })

  it('marks running turns cancelled when Moxy stops', async () => {
    const { adapter, workers } = await setup()
    const worker = await workers.start({ folder: await temporaryRepo(), engine: 'claude', prompt: 'Work' })
    await adapter.turnStarted(sessionName(worker.id))

    expect(workers.interruptAll()).toEqual([{ workerId: worker.id, number: 1 }])
    await workers.idle()
    expect((await workers.result(worker.id)).turns[0]).toMatchObject({ status: 'cancelled', error: 'Moxy stopped during this turn' })
  })
})
