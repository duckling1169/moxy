import { randomBytes } from 'node:crypto'

import type { Merge, Task, TaskDetail, Worker } from '../contracts/api.js'
import { samePath } from '../repos/folders.js'
import type { Merger } from '../repos/merge.js'
import type { Worktrees } from '../repos/worktrees.js'
import { errorText } from '../shared/errors.js'
import type { DelegateInput, Workers } from '../workers/service.js'
import type { TaskNotes, TaskStore } from './store.js'

export type NewTask = { title: string; folder?: string; plan?: string; testing?: string }

export type TaskDelegation = Omit<DelegateInput, 'taskId' | 'folder'> & { folder?: string }

export type TasksOptions = {
  store: TaskStore
  workers: Workers
  worktrees: Worktrees
  merger: Merger
  onReady?: (task: Task) => void
}

export class Tasks {
  constructor(private readonly options: TasksOptions) {}

  private get store(): TaskStore {
    return this.options.store
  }

  async create(input: NewTask): Promise<Task> {
    const title = input.title.trim()
    if (!title) throw new Error('a title is required')
    const repo = input.folder
      ? await this.options.worktrees.repoOf(input.folder).catch(() => {
          throw new Error(`folder not found: ${input.folder}`)
        })
      : null
    return this.store.create({
      id: randomBytes(4).toString('hex'),
      title,
      repoRoot: repo?.root ?? null,
      plan: input.plan ?? '',
      testing: input.testing ?? '',
    })
  }

  update(id: string, notes: TaskNotes): Task {
    if (notes.title !== undefined && !notes.title.trim()) throw new Error('a title cannot be empty')
    return this.store.update(id, notes)
  }

  get(id: string): TaskDetail {
    return { task: this.store.mustGet(id), workers: this.options.workers.listForTask(id), merges: this.store.merges(id) }
  }

  list(): Task[] {
    return this.store.list()
  }

  async delegate(taskId: string, input: TaskDelegation): Promise<Worker> {
    const task = this.store.mustGet(taskId)
    if (task.status === 'done') throw new Error(`task ${taskId} is done; reopen it first`)
    const folder = input.folder ?? task.repoRoot
    if (!folder) throw new Error(`task ${taskId} has no repo, so the worker needs a folder`)
    if (task.repoRoot) {
      const repo = await this.options.worktrees.repoOf(folder).catch(() => null)
      if (!repo || !samePath(repo.root, task.repoRoot)) throw new Error(`${folder} is not in task ${taskId}'s repo ${task.repoRoot}`)
    }
    return this.options.workers.delegate({ ...input, folder, taskId })
  }

  async merge(taskId: string, workerId: string): Promise<Merge> {
    this.store.mustGet(taskId)
    const worker = this.options.workers.get(workerId)
    if (worker.taskId !== taskId) throw new Error(`worker ${workerId} does not belong to task ${taskId}`)
    if (!worker.repo) throw new Error(`worker ${workerId} did not work in a git repo, so there is nothing to merge`)
    if (worker.status === 'running') throw new Error(`worker ${workerId} is still working; wait for it or stop it first`)
    const repo = worker.repo
    const id = this.store.startMerge({ taskId, workerId, repoRoot: repo.root, branch: repo.branch })
    let revision: string
    try {
      revision = await this.options.merger.merge({
        repoRoot: repo.root,
        base: repo.base,
        branch: repo.branch,
        worktree: worker.cwd,
        title: worker.title,
      })
    } catch (error) {
      return this.store.endMerge(id, { status: 'refused', revision: null, error: errorText(error) })
    }
    const merged = this.store.endMerge(id, { status: 'merged', revision, error: null })
    this.store.supersedeDone(repo.root, revision)
    return merged
  }

  async ready(taskId: string, delivery: { revision?: string; howToTry: string }): Promise<Task> {
    const task = this.store.mustGet(taskId)
    const howToTry = delivery.howToTry.trim()
    if (!howToTry) throw new Error('say how the user can try it')
    if (task.repoRoot && !delivery.revision) throw new Error(`task ${taskId} is in ${task.repoRoot}, so give the revision to try`)
    if (!task.repoRoot && delivery.revision) throw new Error(`task ${taskId} has no repo, so it has no revision`)
    let workers = this.checkDeliveryIdle(taskId)
    let revision = null
    if (task.repoRoot && delivery.revision) {
      const base = workers.at(-1)?.repo?.base
      revision = await this.options.worktrees.deliveryCommit(task.repoRoot, delivery.revision, base)
      workers = this.checkDeliveryIdle(taskId)
      if (workers.at(-1)?.repo?.base !== base) throw new Error(`task ${taskId}'s delivery branch changed; try ready again`)
    }
    const current = this.store.mustGet(taskId)
    const delivered = this.store.deliver(taskId, revision, howToTry)
    if (current.status !== 'done' || current.revision !== revision || current.howToTry !== howToTry || current.supersededBy !== null)
      this.options.onReady?.(delivered)
    return delivered
  }

  private checkDeliveryIdle(taskId: string): Worker[] {
    const workers = this.options.workers.listForTask(taskId)
    const running = workers.find(worker => worker.status === 'running')
    if (running) throw new Error(`worker ${running.id} is still running on task ${taskId}; wait for it or stop it before calling ready`)
    if (this.store.merges(taskId).some(merge => merge.status === 'running')) {
      throw new Error(`a merge is still running on task ${taskId}; wait for it before calling ready`)
    }
    return workers
  }

  reopen(taskId: string, feedback: string): Task {
    const note = feedback.trim()
    if (!note) throw new Error('feedback is required')
    return this.store.reopen(taskId, `Feedback: ${note}`)
  }

  reconcile(): Merge[] {
    return this.store.interruptRunningMerges('Moxy restarted during this merge; check the checkout for an unfinished merge')
  }
}
