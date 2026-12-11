import { randomBytes } from 'node:crypto'

import type { ClosedTaskStatus, Merge, Task, TaskDetail, TaskPage, TaskStatus, Worker } from '../contracts/api.js'
import { samePath } from '../repos/folders.js'
import type { MergeRequest, Merger } from '../repos/merge.js'
import type { Worktrees } from '../repos/worktrees.js'
import { errorText } from '../shared/errors.js'
import type { StartWorkerInput, Workers } from '../workers/service.js'
import type { TaskMutation, TaskNotes, TaskStore } from './store.js'
import { planStatus } from './transitions.js'

export type NewTask = { title: string; folder?: string; plan?: string; testing?: string }

export type TaskUpdate = TaskNotes & {
  status?: TaskStatus
  revision?: string
  howToTry?: string
  feedback?: string
  reason?: string
  replacedBy?: string
  waitingOn?: string
}

export type TaskWorkerInput = Omit<StartWorkerInput, 'taskId' | 'folder'> & { folder?: string }

export type TasksOptions = {
  store: TaskStore
  workers: Workers
  worktrees: Worktrees
  merger: Merger
  onCompleted?: (task: Task) => void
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

  async update(id: string, patch: TaskUpdate): Promise<Task> {
    if (patch.title !== undefined && !patch.title.trim()) throw new Error('a title cannot be empty')
    const baseNotes: TaskNotes = {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.plan !== undefined ? { plan: patch.plan } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.testing !== undefined ? { testing: patch.testing } : {}),
    }
    const change = planStatus(this.store.mustGet(id), patch, replacement => this.store.get(replacement) !== null)
    if (patch.status === 'completed')
      return this.complete(id, { ...baseNotes, ...change }, { revision: patch.revision, howToTry: patch.howToTry ?? '' })
    if (patch.revision !== undefined || patch.howToTry !== undefined) {
      throw new Error('revision and howToTry can only be set when completing a task with status "completed"')
    }
    const mutation: TaskMutation = { ...baseNotes, ...change }
    if (patch.feedback !== undefined) {
      const note = patch.feedback.trim()
      if (!note) throw new Error('feedback is required')
      mutation.appendNote = `Feedback: ${note}`
    }
    return this.store.update(id, mutation)
  }

  get(id: string): TaskDetail {
    return { task: this.store.mustGet(id), workers: this.options.workers.listForTask(id), merges: this.store.merges(id) }
  }

  list(): Task[] {
    return this.store.list()
  }

  listOpen(): Task[] {
    return this.store.listOpen()
  }

  count(status: ClosedTaskStatus): number {
    return this.store.count(status)
  }

  listPage(status: ClosedTaskStatus, options?: { limit?: number; before?: string }): TaskPage {
    const { tasks, cursor } = this.store.listPage(status, options)
    const workers = this.options.workers.listForTasks(tasks.map(task => task.id))
    return { tasks, workers, cursor }
  }

  async startWorker(taskId: string, input: TaskWorkerInput): Promise<Worker> {
    const task = this.store.mustGet(taskId)
    if (task.status !== 'in_progress') throw new Error(`task ${taskId} is ${task.status}; reopen it first`)
    const folder = input.folder ?? task.repoRoot
    if (!folder) throw new Error(`task ${taskId} has no repo, so the worker needs a folder`)
    if (task.repoRoot) {
      const repo = await this.options.worktrees.repoOf(folder).catch(() => null)
      if (!repo || !samePath(repo.root, task.repoRoot)) throw new Error(`${folder} is not in task ${taskId}'s repo ${task.repoRoot}`)
    }
    return this.options.workers.start({ ...input, folder, taskId })
  }

  async merge(taskId: string, workerId: string): Promise<Merge> {
    this.store.mustGet(taskId)
    const worker = this.options.workers.get(workerId)
    if (worker.taskId !== taskId) throw new Error(`worker ${workerId} does not belong to task ${taskId}`)
    if (!worker.repo) throw new Error(`worker ${workerId} did not work in a git repo, so there is nothing to merge`)
    if (worker.status === 'in_progress') throw new Error(`worker ${workerId} is still working; wait for it or stop it first`)
    const repo = worker.repo
    return this.options.workers.whileIdle(workerId, () =>
      this.mergeWorker(taskId, workerId, {
        repoRoot: repo.root,
        base: repo.base,
        baseCommit: repo.baseCommit,
        branch: repo.branch,
        worktree: worker.cwd,
        title: worker.title,
      }),
    )
  }

  private async mergeWorker(taskId: string, workerId: string, request: MergeRequest): Promise<Merge> {
    const id = this.store.startMerge({ taskId, workerId, repoRoot: request.repoRoot, branch: request.branch })
    let result: Awaited<ReturnType<Merger['merge']>>
    try {
      result = await this.options.merger.merge(request)
    } catch (error) {
      return this.store.endMerge(id, { status: 'failed', revision: null, error: errorText(error) })
    }
    const merged = this.store.endMerge(id, { status: 'completed', revision: result.revision, error: null })
    if (result.verified) await this.options.merger.cleanup(request)
    return merged
  }

  reconcile(): Merge[] {
    return this.store.interruptRunningMerges('Moxy restarted during this merge; check the checkout for an unfinished merge')
  }

  private async complete(taskId: string, notes: TaskMutation, delivery: { revision?: string; howToTry: string }): Promise<Task> {
    const task = this.store.mustGet(taskId)
    const howToTry = delivery.howToTry.trim()
    if (!howToTry) throw new Error('say how the user can try it')
    if (task.repoRoot && !delivery.revision) throw new Error(`task ${taskId} is in ${task.repoRoot}, so give the revision to try`)
    if (!task.repoRoot && delivery.revision) throw new Error(`task ${taskId} has no repo, so it has no revision`)
    let workers = this.checkDeliveryIdle(taskId)
    let revision: string | null = null
    if (task.repoRoot && delivery.revision) {
      const base = workers.at(-1)?.repo?.base
      revision = await this.options.worktrees.deliveryCommit(task.repoRoot, delivery.revision, base)
      workers = this.checkDeliveryIdle(taskId)
      if (workers.at(-1)?.repo?.base !== base) throw new Error(`task ${taskId}'s delivery branch changed; try completing again`)
    }
    const current = this.store.mustGet(taskId)
    const delivered = this.store.update(taskId, {
      ...notes,
      status: 'completed',
      revision,
      howToTry,
    })
    if (current.status !== 'completed' || current.revision !== revision || current.howToTry !== howToTry) {
      this.options.onCompleted?.(delivered)
    }
    return delivered
  }

  private checkDeliveryIdle(taskId: string): Worker[] {
    const workers = this.options.workers.listForTask(taskId)
    const running = workers.find(worker => worker.status === 'in_progress')
    if (running) throw new Error(`worker ${running.id} is still running on task ${taskId}; wait for it or stop it before completing`)
    if (this.store.merges(taskId).some(merge => merge.status === 'in_progress')) {
      throw new Error(`a merge is still running on task ${taskId}; wait for it before completing`)
    }
    return workers
  }
}
