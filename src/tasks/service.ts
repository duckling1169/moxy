import { randomBytes } from 'node:crypto'

import type { ClosedTaskStatus, Merge, Task, TaskDetail, TaskPage, TaskStatus, Worker } from '../contracts/api.js'
import type { Notes } from '../recall/notes.js'
import type { Projects } from '../recall/projects.js'
import { samePath } from '../repos/folders.js'
import type { MergeRequest, Merger } from '../repos/merge.js'
import type { Worktrees } from '../repos/worktrees.js'
import { errorText } from '../shared/errors.js'
import type { StartWorkerInput, Workers } from '../workers/service.js'
import type { TaskFields, TaskMutation, TaskStore } from './store.js'
import { planStatus } from './transitions.js'

type TaskLinks = { projectIds?: number[]; repos?: string[] }

export type NewTask = TaskLinks & { title: string; folder?: string; plan?: string; testing?: string }

export type TaskUpdate = TaskFields &
  TaskLinks & {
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
  notes: Pick<Notes, 'createInTransaction' | 'listForTask' | 'getForTask'>
  projects: Pick<Projects, 'listForTask' | 'setForTask'>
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
    const repoRoot = input.folder ? await this.repoRoot(input.folder) : null
    const repos = input.repos ? await this.resolveRepos(input.repos) : undefined
    return this.store.transaction(() => {
      const task = this.store.create({
        id: randomBytes(4).toString('hex'),
        title,
        repoRoot,
        plan: input.plan ?? '',
        testing: input.testing ?? '',
      })
      this.setLinks(task.id, { projectIds: input.projectIds, repos })
      return task
    })
  }

  async update(id: string, patch: TaskUpdate): Promise<Task> {
    if (patch.title !== undefined && !patch.title.trim()) throw new Error('a title cannot be empty')
    const { projectIds, repos, feedback, title, plan, testing } = patch
    if (feedback !== undefined && !feedback.trim()) throw new Error('feedback is required')
    if (feedback !== undefined && patch.status !== undefined && patch.status !== 'in_progress') {
      throw new Error('feedback only applies to an in_progress task')
    }
    const links = { projectIds, repos: repos ? await this.resolveRepos(repos) : undefined }
    const current = this.store.mustGet(id)
    const status = feedback !== undefined && current.status === 'completed' ? 'in_progress' : patch.status
    const change = planStatus(current, { ...patch, status }, replacement => this.store.get(replacement) !== null)
    const fields = { title, plan, testing, ...change }
    if (status === 'completed') return this.complete(id, { ...patch, ...links }, fields)
    if (patch.revision !== undefined || patch.howToTry !== undefined) {
      throw new Error('revision and howToTry can only be set when completing a task with status "completed"')
    }
    return this.store.transaction(() => {
      const task = this.store.update(id, fields)
      this.setLinks(id, links)
      if (feedback !== undefined)
        this.options.notes.createInTransaction({ title: `Feedback on task ${id}`, body: feedback, taskIds: [id] }, id)
      return task
    })
  }

  private async repoRoot(folder: string): Promise<string | null> {
    const repo = await this.options.worktrees.repoOf(folder).catch(() => {
      throw new Error(`folder not found: ${folder}`)
    })
    return repo?.root ?? null
  }

  private async resolveRepos(folders: readonly string[]): Promise<string[]> {
    const roots = await Promise.all(
      folders.map(async folder => {
        const root = await this.repoRoot(folder)
        if (!root) throw new Error(`${folder} is not in a Git repository`)
        return root
      }),
    )
    return roots.filter((root, index) => !roots.slice(0, index).some(previous => samePath(previous, root)))
  }

  private setLinks(id: string, links: TaskLinks): void {
    if (links.repos !== undefined) this.store.setRepos(id, links.repos)
    if (links.projectIds !== undefined) this.options.projects.setForTask(id, links.projectIds)
  }

  get(id: string): TaskDetail {
    const task = this.store.mustGet(id)
    const notes = this.options.notes.listForTask(id)
    return {
      task,
      workers: this.options.workers.listForTask(id),
      merges: this.store.merges(id),
      repoRoots: this.store.repos(id),
      noteRefs: notes.items,
      noteRefsNextOffset: notes.nextOffset,
      projects: this.options.projects.listForTask(id),
    }
  }

  listNotes(id: string, offset?: number): ReturnType<Notes['listForTask']> {
    this.store.mustGet(id)
    return this.options.notes.listForTask(id, offset)
  }

  getNote(id: string, input: Parameters<Notes['getForTask']>[1]): ReturnType<Notes['getForTask']> {
    this.store.mustGet(id)
    return this.options.notes.getForTask(id, input)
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
      const allowedRoots = [task.repoRoot, ...this.store.repos(taskId)]
      if (!repo || !allowedRoots.some(root => samePath(repo.root, root))) {
        throw new Error(`${folder} is not in task ${taskId}'s repo ${task.repoRoot} or an associated repository`)
      }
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

  private async complete(taskId: string, delivery: TaskUpdate, fields: TaskMutation): Promise<Task> {
    const task = this.store.mustGet(taskId)
    const howToTry = delivery.howToTry?.trim()
    if (!howToTry) throw new Error('say how the user can try it')
    if (task.repoRoot && !delivery.revision) throw new Error(`task ${taskId} is in ${task.repoRoot}, so give the revision to try`)
    if (!task.repoRoot && delivery.revision) throw new Error(`task ${taskId} has no repo, so it has no revision`)
    let workers = this.checkDeliveryIdle(taskId)
    let revision: string | null = null
    if (task.repoRoot && delivery.revision) {
      const base = executionBase(workers, task.repoRoot)
      revision = await this.options.worktrees.deliveryCommit(task.repoRoot, delivery.revision, base)
      workers = this.checkDeliveryIdle(taskId)
      if (executionBase(workers, task.repoRoot) !== base) throw new Error(`task ${taskId}'s delivery branch changed; try completing again`)
    }
    const current = this.store.mustGet(taskId)
    const delivered = this.store.transaction(() => {
      const updated = this.store.update(taskId, { ...fields, status: 'completed', revision, howToTry })
      this.setLinks(taskId, delivery)
      return updated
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

function executionBase(workers: Worker[], repoRoot: string): string | undefined {
  return workers.findLast(worker => worker.repo && samePath(worker.repo.root, repoRoot))?.repo?.base
}
