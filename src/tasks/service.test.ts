import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { Notes } from '../recall/notes.js'
import { Projects } from '../recall/projects.js'
import { Merger } from '../repos/merge.js'
import { Worktrees } from '../repos/worktrees.js'
import { exec, execOk } from '../shared/exec.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import { brief, silentLog, temporaryHome, temporaryRepo } from '../testing/harness.js'
import { sessionName, Workers } from '../workers/service.js'
import { WorkerStore } from '../workers/store.js'
import { Tasks } from './service.js'
import { TaskStore } from './store.js'
import type { Task } from '../contracts/api.js'

async function setup(onCompleted?: (task: Task) => void) {
  const path = join(await temporaryHome(), 'moxy.db')
  const repo = await temporaryRepo()
  const adapter = new FakeAdapter()
  let database = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const open = () => {
    const worktrees = new Worktrees()
    const workers = new Workers({
      store: new WorkerStore(database),
      adapters: adapter,
      worktrees,
      protectedFolders: [],
      isInstalled: () => true,
      log: silentLog,
    })
    const projects = new Projects(database)
    const notes = new Notes(database)
    return {
      workers,
      projects,
      tasks: new Tasks({ store: new TaskStore(database), notes, projects, workers, worktrees, merger: new Merger(), onCompleted }),
    }
  }
  const services = open()
  const work = async (taskId: string, prompt: string, files: Record<string, string>) => {
    const worker = await services.tasks.startWorker(taskId, { engine: 'claude', ...brief(prompt) })
    await adapter.turnStarted(sessionName(worker.id))
    for (const [file, text] of Object.entries(files)) await writeFile(join(worker.cwd, file), text)
    adapter.answer(sessionName(worker.id), { output: `Did: ${prompt}` })
    await services.workers.settled(worker.id)
    return worker
  }
  return {
    repo,
    adapter,
    ...services,
    work,
    taskStore: () => new TaskStore(database),
    git: (...args: string[]) => execOk(exec, ['git', '-C', repo, ...args]).then(out => out.trim()),
    restart: () => {
      database.close()
      database = Database.open(path, MOXY_SCHEMA)
      return open()
    },
  }
}

describe('Tasks', () => {
  it('keeps an empty worker available and reports no changes to merge', async () => {
    const { repo, tasks, work } = await setup()
    const task = await tasks.create({ title: 'Review', folder: repo })
    const worker = await work(task.id, 'Review', {})
    expect(await tasks.merge(task.id, worker.id)).toMatchObject({ status: 'failed', revision: null, error: 'no changes to merge' })
    await expect(access(worker.cwd)).resolves.toBeUndefined()
  })

  it('keeps the worker diff across a merge, checkout removal and restart', async () => {
    const { repo, tasks, work, workers, git, restart } = await setup()
    const task = await tasks.create({ title: 'Add a file', folder: repo })
    const worker = await work(task.id, 'Add a file', { 'new.txt': 'new\n' })
    const before = await workers.changes(worker.id)

    expect(await tasks.merge(task.id, worker.id)).toMatchObject({ status: 'completed' })
    await expect(access(worker.cwd)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await git('branch', '--list', 'moxy/*')).toBe('')
    expect(await git('worktree', 'list', '--porcelain')).not.toContain('refs/heads/moxy/')
    const reopened = restart().workers
    expect((await reopened.changes(worker.id)).diff).toEqual(before.diff)
    expect(await reopened.result(worker.id, { diff: true })).toMatchObject({
      diff: before.diff,
      facts: { changedFiles: ['new.txt'] },
    })
  })

  it('retains a fast-forwarded worker and uses its own diff even after an unrelated merge', async () => {
    const { repo, tasks, work, workers, git } = await setup()
    const task = await tasks.create({ title: 'Already delivered', folder: repo })
    const worker = await work(task.id, 'First', { 'first.txt': 'first\n' })
    const branch = String(worker.repo?.branch)
    await execOk(exec, ['git', '-C', worker.cwd, 'add', '.'])
    await execOk(exec, ['git', '-C', worker.cwd, 'commit', '-qm', 'First'])
    await git('merge', '--ff-only', branch)
    const other = await work(task.id, 'Second', { 'second.txt': 'second\n' })
    const merged = await tasks.merge(task.id, other.id)

    expect(await tasks.merge(task.id, worker.id)).toMatchObject({ status: 'completed', revision: merged.revision })
    await expect(access(worker.cwd)).resolves.toBeUndefined()
    expect(await git('branch', '--list', branch)).toContain(branch)
    expect((await workers.changes(worker.id)).diff?.files.map(file => file.path)).toEqual(['first.txt'])
  })

  it('announces concurrent identical repo deliveries only once', async () => {
    const deliveries: Task[] = []
    const { repo, tasks } = await setup(task => deliveries.push(task))
    const task = await tasks.create({ title: 'Ready once', folder: repo })
    await Promise.all([
      tasks.update(task.id, { status: 'completed', revision: 'HEAD', howToTry: 'Read README.md' }),
      tasks.update(task.id, { status: 'completed', revision: 'HEAD', howToTry: 'Read README.md' }),
    ])
    expect(deliveries).toHaveLength(1)
  })

  it('requires the revision to have reached the branch merge targets', async () => {
    const { repo, tasks, work, git } = await setup()
    const task = await tasks.create({ title: 'Deliver a change', folder: repo })
    const worker = await work(task.id, 'Change', { 'new.txt': 'new\n' })
    await execOk(exec, ['git', '-C', worker.cwd, 'add', '.'])
    await execOk(exec, ['git', '-C', worker.cwd, 'commit', '-qm', 'Worker change'])
    const revision = await git('rev-parse', String(worker.repo?.branch))
    const delivery = { status: 'completed' as const, revision, howToTry: 'Read new.txt' }

    await expect(tasks.update(task.id, delivery)).rejects.toThrow('delivery branch main')
    await git('switch', '--detach', revision)
    await expect(tasks.update(task.id, delivery)).rejects.toThrow('delivery branch main')
    await git('switch', 'main')
    expect(await tasks.merge(task.id, worker.id)).toMatchObject({ status: 'completed' })
    expect(await tasks.update(task.id, delivery)).toMatchObject({ status: 'completed', revision })
  })

  it('requires active workers and merges to finish before delivery', async () => {
    const { repo, tasks, adapter, workers } = await setup()
    const task = await tasks.create({ title: 'Busy task', folder: repo })
    const worker = await tasks.startWorker(task.id, { engine: 'claude', ...brief('Change') })
    const delivery = { status: 'completed' as const, revision: 'HEAD', howToTry: 'Read README.md' }
    await adapter.turnStarted(sessionName(worker.id))
    await expect(tasks.update(task.id, delivery)).rejects.toThrow(`worker ${worker.id} is still running`)
    adapter.answer(sessionName(worker.id), { output: 'Done' })
    await workers.settled(worker.id)

    const merging = tasks.merge(task.id, worker.id)
    await expect(tasks.update(task.id, delivery)).rejects.toThrow('merge is still running')
    await merging
    expect(tasks.get(task.id).task.status).toBe('in_progress')
  })

  it('announces a committed delivery once, and stays quiet on restart or an identical completion call', async () => {
    const deliveries: Task[] = []
    const { tasks, restart, taskStore } = await setup(task => {
      expect(taskStore().mustGet(task.id).status).toBe('completed')
      deliveries.push(task)
    })
    const task = await tasks.create({ title: 'Release notes' })
    await expect(tasks.update(task.id, { status: 'completed', howToTry: '' })).rejects.toThrow('say how')
    expect(deliveries).toHaveLength(0)
    await tasks.update(task.id, { status: 'completed', howToTry: 'Read notes.md' })
    await tasks.update(task.id, { status: 'completed', howToTry: 'Read notes.md' })
    expect(deliveries).toHaveLength(1)
    const restarted = restart()
    expect(deliveries).toHaveLength(1)
    await restarted.tasks.update(task.id, { status: 'completed', howToTry: 'Read notes.md' })
    expect(deliveries).toHaveLength(1)
    await restarted.tasks.update(task.id, { status: 'completed', howToTry: 'Read revised notes.md' })
    expect(deliveries).toHaveLength(2)
  })

  it('merges two tasks in one repo, survives a desktop edit and completes them', async () => {
    const { repo, tasks, work, git } = await setup()
    const header = await tasks.create({ title: 'Add a header', folder: repo, testing: 'Refresh http://localhost:5173' })
    const footer = await tasks.create({ title: 'Add a footer', folder: join(repo, '.') })
    expect(header).toMatchObject({ status: 'in_progress', repoRoot: repo })

    const headerWorker = await work(header.id, 'Add a header', { 'header.txt': 'header\n' })
    const footerWorker = await work(footer.id, 'Add a footer', { 'footer.txt': 'footer\n' })
    expect(tasks.get(header.id).workers.map(worker => worker.id)).toEqual([headerWorker.id])

    await writeFile(join(repo, 'README.md'), '# edited on the desktop\n')
    const failed = await tasks.merge(header.id, headerWorker.id)
    expect(failed).toMatchObject({ status: 'failed', error: `${repo} has uncommitted changes: README.md` })
    expect(await readFile(join(repo, 'README.md'), 'utf8')).toBe('# edited on the desktop\n')

    await git('commit', '-qam', 'Desktop edit')
    const first = await tasks.merge(header.id, headerWorker.id)
    expect(first).toMatchObject({ status: 'completed' })
    const completedHeader = await tasks.update(header.id, {
      status: 'completed',
      revision: String(first.revision),
      howToTry: 'Refresh the page',
    })
    expect(completedHeader).toMatchObject({ status: 'completed', revision: first.revision })

    const second = await tasks.merge(footer.id, footerWorker.id)
    expect(second).toMatchObject({ status: 'completed' })
    expect((await git('ls-files')).split('\n').sort()).toEqual(['README.md', 'footer.txt', 'header.txt'])
    expect(tasks.get(header.id).task.status).toBe('completed')

    expect(await tasks.merge(footer.id, footerWorker.id)).toMatchObject({ status: 'completed', revision: second.revision })
  })

  it('runs merges into one repo one at a time', async () => {
    const { repo, tasks, work, git } = await setup()
    const one = await tasks.create({ title: 'One', folder: repo })
    const two = await tasks.create({ title: 'Two', folder: repo })
    const [oneWorker, twoWorker] = [await work(one.id, 'One', { 'one.txt': '1\n' }), await work(two.id, 'Two', { 'two.txt': '2\n' })]

    const merged = await Promise.all([tasks.merge(one.id, oneWorker.id), tasks.merge(two.id, twoWorker.id)])
    expect(merged.map(merge => merge.status)).toEqual(['completed', 'completed'])
    expect(merged[1].revision).toBe(await git('rev-parse', 'HEAD'))
    expect((await git('ls-files')).split('\n').sort()).toEqual(['README.md', 'one.txt', 'two.txt'])
  })

  it('refuses a conflicting merge and leaves the checkout clean', async () => {
    const { repo, tasks, work, git } = await setup()
    const task = await tasks.create({ title: 'Rewrite the readme', folder: repo })
    const worker = await work(task.id, 'Rewrite the readme', { 'README.md': '# from the worker\n' })
    await writeFile(join(repo, 'README.md'), '# from the desktop\n')
    await git('commit', '-qam', 'Desktop edit')

    const failed = await tasks.merge(task.id, worker.id)
    expect(failed).toMatchObject({ status: 'failed', error: `${worker.repo?.branch} conflicts with main in README.md` })
    expect(await git('status', '--porcelain')).toBe('')
  })

  it('refuses a checkout on another branch and a worker from another task', async () => {
    const { repo, tasks, work, git } = await setup()
    const task = await tasks.create({ title: 'One', folder: repo })
    const other = await tasks.create({ title: 'Two', folder: repo })
    const worker = await work(task.id, 'One', { 'one.txt': '1\n' })
    await expect(tasks.merge(other.id, worker.id)).rejects.toThrow('does not belong to task')

    await git('switch', '-qc', 'elsewhere')
    expect(await tasks.merge(task.id, worker.id)).toMatchObject({ status: 'failed', error: `${repo} is on elsewhere, not main` })
  })

  it('reopens a completed task with linked feedback and preserves its delivery', async () => {
    const { tasks, restart } = await setup()
    const task = await tasks.create({ title: 'Write release notes' })
    await expect(tasks.update(task.id, { status: 'completed', revision: 'HEAD', howToTry: 'Read them' })).rejects.toThrow('has no revision')

    expect(await tasks.update(task.id, { status: 'completed', howToTry: 'Read notes.md' })).toMatchObject({ status: 'completed' })
    await expect(tasks.startWorker(task.id, { engine: 'codex', ...brief('More'), folder: '/' })).rejects.toThrow(
      'is completed; reopen it first',
    )
    expect(await tasks.update(task.id, { feedback: 'Too long' })).toMatchObject({
      status: 'in_progress',
      howToTry: 'Read notes.md',
    })
    await tasks.update(task.id, { status: 'completed', howToTry: 'Read notes.md' })
    await tasks.update(task.id, { status: 'in_progress', feedback: 'One more thing' })
    const restarted = restart().tasks
    const detail = restarted.get(task.id)
    const feedback = detail.noteRefs.map(note => restarted.getNote(task.id, { id: note.id }))
    expect(feedback).toEqual(
      expect.arrayContaining([expect.objectContaining({ body: 'Too long' }), expect.objectContaining({ body: 'One more thing' })]),
    )
  })

  it('keeps tasks across a restart and marks an unfinished merge cancelled', async () => {
    const { repo, tasks, work, restart, taskStore } = await setup()
    const task = await tasks.create({ title: 'Keep me', folder: repo, plan: 'Small change' })
    const worker = await work(task.id, 'Keep me', { 'keep.txt': 'kept\n' })
    taskStore().startMerge({ taskId: task.id, workerId: worker.id, repoRoot: repo, branch: String(worker.repo?.branch) })

    const restarted = restart()
    expect(restarted.tasks.reconcile()).toMatchObject([{ status: 'cancelled', workerId: worker.id }])
    expect(restarted.tasks.get(task.id)).toMatchObject({ task: { title: 'Keep me', plan: 'Small change' }, workers: [{ id: worker.id }] })
    expect(await restarted.tasks.merge(task.id, worker.id)).toMatchObject({ status: 'completed' })
  })
})

describe('task states', () => {
  it('replaces project and repository links without choosing an execution repository', async () => {
    const { repo, tasks, projects } = await setup()
    const one = projects.create({ name: 'One', purpose: 'First purpose', repos: [repo] })
    const two = projects.create({ name: 'Two', purpose: 'Second purpose' })
    const task = await tasks.create({ title: 'Cross-project work', projectIds: [one.id, two.id], repos: [repo, repo] })
    expect(task.repoRoot).toBeNull()
    expect(tasks.get(task.id)).toMatchObject({ projects: [{ id: one.id }, { id: two.id }], repoRoots: [repo] })
    await expect(tasks.update(task.id, { projectIds: [999], repos: [] })).rejects.toThrow('project 999 not found')
    expect(tasks.get(task.id).repoRoots).toEqual([repo])
    await tasks.update(task.id, { projectIds: [], repos: [] })
    expect(tasks.get(task.id)).toMatchObject({ projects: [], repoRoots: [] })
  })

  it('parks, drops and reopens a task, clearing waiting_on and the reason', async () => {
    const { tasks } = await setup()
    const first = await tasks.create({ title: 'First' })
    const second = await tasks.create({ title: 'Second' })
    expect((await tasks.update(first.id, { waitingOn: 'Your OK' })).waitingOn).toBe('Your OK')
    expect((await tasks.update(first.id, { waitingOn: '' })).waitingOn).toBeNull()

    await tasks.update(first.id, { waitingOn: 'Your OK' })
    const held = await tasks.update(first.id, { status: 'on_hold', reason: 'Parked' })
    expect(held).toMatchObject({ status: 'on_hold', statusReason: 'Parked', waitingOn: null })
    await expect(tasks.startWorker(first.id, { engine: 'claude', ...brief('x') })).rejects.toThrow('is on_hold; reopen it first')

    const dropped = await tasks.update(first.id, { status: 'dropped', reason: 'Replaced', replacedBy: second.id })
    expect(dropped).toMatchObject({ status: 'dropped', statusReason: 'Replaced', replacedBy: second.id })
    const reopened = await tasks.update(first.id, { status: 'in_progress' })
    expect(reopened).toMatchObject({ status: 'in_progress', statusReason: null, replacedBy: null })
  })

  it('clears waiting_on when completing', async () => {
    const { tasks } = await setup()
    const task = await tasks.create({ title: 'Ask' })
    await tasks.update(task.id, { waitingOn: 'Which one?' })
    const done = await tasks.update(task.id, { status: 'completed', howToTry: 'Look' })
    expect(done).toMatchObject({ status: 'completed', waitingOn: null })
  })

  it('lists on-hold tasks as open, and pages dropped and completed tasks separately', async () => {
    const { tasks } = await setup()
    const held = await tasks.create({ title: 'Held' })
    await tasks.update(held.id, { status: 'on_hold', reason: 'Later' })
    expect(tasks.listOpen().map(task => task.id)).toEqual([held.id])
    await tasks.update(held.id, { status: 'completed', howToTry: 'Look' })
    expect(tasks.listOpen()).toEqual([])
    const gone = await tasks.create({ title: 'Gone' })
    await tasks.update(gone.id, { status: 'dropped', reason: 'Abandoned' })
    expect(tasks.listOpen()).toEqual([])
    expect(tasks.count('dropped')).toBe(1)
    expect(tasks.listPage('dropped').tasks.map(task => task.id)).toEqual([gone.id])
    expect(tasks.listPage('completed').tasks.map(task => task.id)).toEqual([held.id])
  })
})
