import type { IncomingMessage } from 'node:http'

import type { EngineLimits, Message, ModelChoice, MoxySettings, Snapshot, StateDelta, Task, Worker } from '../contracts/api.js'
import type { LearnTopic } from '../contracts/learn.js'
import { compareWorkers, messageKey } from '../contracts/state-delta.js'
import type { Limits } from '../engines/limits/service.js'
import type { LearnService } from '../learn/service.js'
import type { Orchestrator } from '../orchestrator/service.js'
import { HttpError } from '../shared/http.js'
import type { Settings } from '../shared/settings.js'
import type { Tasks } from '../tasks/service.js'
import type { Workers } from '../workers/service.js'

export const INITIAL_CONVERSATION_LIMIT = 50
export const INITIAL_STANDALONE_WORKER_LIMIT = 20

export function parsePageParams(req: IncomingMessage): { limit?: number; before?: string; searchParams: URLSearchParams } {
  const searchParams = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams
  const rawLimit = searchParams.get('limit')
  let limit: number | undefined
  if (rawLimit !== null) {
    limit = Number(rawLimit)
    if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, 'limit must be a positive integer')
  }
  const before = searchParams.get('before') ?? undefined
  return { limit, before, searchParams }
}

export type StateSyncDeps = {
  host: string
  orchestrator: Pick<Orchestrator, 'state' | 'conversation' | 'conversationPage'>
  tasks: Pick<Tasks, 'list' | 'listOpen' | 'count'>
  workers: Pick<Workers, 'list' | 'listForTasks' | 'countStandalone' | 'listStandalonePage'>
  learn: Pick<LearnService, 'listTopics' | 'homeRunning'>
  limits: Pick<Limits, 'snapshot'>
  settings: Pick<Settings, 'current'>
  initialRevision: number
}

type CapturedState = {
  orchestrator: ModelChoice
  orchestratorJson: string
  settings: MoxySettings
  settingsJson: string
  limits: EngineLimits[]
  limitsJson: string
  learnHomeRunning: boolean
  completedTaskCount: number
  droppedTaskCount: number
  standaloneWorkerCount: number
  messages: Message[]
  tasks: Task[]
  workers: Worker[]
  learnTopics: LearnTopic[]
}

type TrackedMaps = {
  orchestratorJson: string
  settingsJson: string
  limitsJson: string
  learnHomeRunning: boolean
  completedTaskCount: number
  droppedTaskCount: number
  standaloneWorkerCount: number
  messages: Map<string, string>
  tasks: Map<string, string>
  workers: Map<string, string>
  learnTopics: Map<string, string>
}

function indexItems<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, string> {
  const map = new Map<string, string>()
  for (const item of items) map.set(keyOf(item), JSON.stringify(item))
  return map
}

function diffCollection<T>(
  prev: Map<string, string>,
  nextItems: readonly T[],
  keyOf: (item: T) => string,
): { next: Map<string, string>; upserted: T[]; removed: string[] } {
  const next = new Map<string, string>()
  const upserted: T[] = []
  for (const item of nextItems) {
    const key = keyOf(item)
    const serialized = JSON.stringify(item)
    next.set(key, serialized)
    if (prev.get(key) !== serialized) upserted.push(item)
  }
  const removed: string[] = []
  for (const key of prev.keys()) {
    if (!next.has(key)) removed.push(key)
  }
  return { next, upserted, removed }
}

function toTracked(state: CapturedState): TrackedMaps {
  return {
    orchestratorJson: state.orchestratorJson,
    settingsJson: state.settingsJson,
    limitsJson: state.limitsJson,
    learnHomeRunning: state.learnHomeRunning,
    completedTaskCount: state.completedTaskCount,
    droppedTaskCount: state.droppedTaskCount,
    standaloneWorkerCount: state.standaloneWorkerCount,
    messages: indexItems(state.messages, messageKey),
    tasks: indexItems(state.tasks, task => task.id),
    workers: indexItems(state.workers, worker => worker.id),
    learnTopics: indexItems(state.learnTopics, topic => topic.id),
  }
}

function buildDelta(
  prev: TrackedMaps,
  next: CapturedState,
  revisions: { prevRevision: number; revision: number },
): { delta: StateDelta; tracked: TrackedMaps } {
  const delta: StateDelta = { prevRevision: revisions.prevRevision, revision: revisions.revision }
  if (prev.orchestratorJson !== next.orchestratorJson) delta.orchestrator = next.orchestrator
  if (prev.settingsJson !== next.settingsJson) delta.settings = next.settings
  if (prev.limitsJson !== next.limitsJson) delta.limits = next.limits
  if (prev.learnHomeRunning !== next.learnHomeRunning) delta.learnHomeRunning = next.learnHomeRunning
  if (prev.completedTaskCount !== next.completedTaskCount) delta.completedTaskCount = next.completedTaskCount
  if (prev.droppedTaskCount !== next.droppedTaskCount) delta.droppedTaskCount = next.droppedTaskCount
  if (prev.standaloneWorkerCount !== next.standaloneWorkerCount) delta.standaloneWorkerCount = next.standaloneWorkerCount

  const messages = diffCollection(prev.messages, next.messages, messageKey)
  if (messages.upserted.length) delta.messages = messages.upserted
  if (messages.removed.length) delta.removedMessages = messages.removed

  const tasks = diffCollection(prev.tasks, next.tasks, task => task.id)
  if (tasks.upserted.length) delta.tasks = tasks.upserted
  if (tasks.removed.length) delta.removedTasks = tasks.removed

  const workers = diffCollection(prev.workers, next.workers, worker => worker.id)
  if (workers.upserted.length) delta.workers = workers.upserted
  if (workers.removed.length) delta.removedWorkers = workers.removed

  const topics = diffCollection(prev.learnTopics, next.learnTopics, topic => topic.id)
  if (topics.upserted.length) delta.learnTopics = topics.upserted
  if (topics.removed.length) delta.removedLearnTopics = topics.removed

  return {
    delta,
    tracked: {
      orchestratorJson: next.orchestratorJson,
      settingsJson: next.settingsJson,
      limitsJson: next.limitsJson,
      learnHomeRunning: next.learnHomeRunning,
      completedTaskCount: next.completedTaskCount,
      droppedTaskCount: next.droppedTaskCount,
      standaloneWorkerCount: next.standaloneWorkerCount,
      messages: messages.next,
      tasks: tasks.next,
      workers: workers.next,
      learnTopics: topics.next,
    },
  }
}

export class StateSync {
  private currentRevision: number
  private dirty = false
  private tracked: TrackedMaps | null = null

  constructor(private readonly deps: StateSyncDeps) {
    this.currentRevision = deps.initialRevision
  }

  markDirty(): void {
    this.dirty = true
  }

  flush(): StateDelta | null {
    if (!this.dirty) return null
    this.dirty = false
    const captured = this.capture()
    const prevRevision = this.currentRevision
    this.currentRevision++
    if (!this.tracked) {
      this.tracked = toTracked(captured)
      return null
    }
    const { delta, tracked } = buildDelta(this.tracked, captured, { prevRevision, revision: this.currentRevision })
    this.tracked = tracked
    return delta
  }

  snapshot(login: string): Snapshot {
    if (!this.tracked) this.tracked = toTracked(this.capture())
    const state = this.deps.orchestrator.state()
    const conversation = this.deps.orchestrator.conversationPage({ limit: INITIAL_CONVERSATION_LIMIT })
    const openTasks = this.deps.tasks.listOpen()
    const openWorkers = this.deps.workers.listForTasks(openTasks.map(task => task.id))
    const standalone = this.deps.workers.listStandalonePage({ limit: INITIAL_STANDALONE_WORKER_LIMIT }).workers
    return {
      revision: this.currentRevision,
      login,
      host: this.deps.host,
      orchestrator: { engine: state.engine, model: state.model, effort: state.effort },
      settings: this.deps.settings.current(),
      limits: this.deps.limits.snapshot(),
      conversation: conversation.entries,
      conversationCursor: conversation.cursor,
      tasks: openTasks,
      completedTaskCount: this.deps.tasks.count('completed'),
      droppedTaskCount: this.deps.tasks.count('dropped'),
      workers: [...openWorkers, ...standalone].sort(compareWorkers),
      standaloneWorkerCount: this.deps.workers.countStandalone(),
      learnTopics: this.deps.learn.listTopics(),
      learnHomeRunning: this.deps.learn.homeRunning(),
    }
  }

  private capture(): CapturedState {
    const state = this.deps.orchestrator.state()
    const orchestrator: ModelChoice = { engine: state.engine, model: state.model, effort: state.effort }
    const settings = this.deps.settings.current()
    const limits = this.deps.limits.snapshot()
    const tasks = this.deps.tasks.list()
    const workers = this.deps.workers.list()
    return {
      orchestrator,
      orchestratorJson: JSON.stringify(orchestrator),
      settings,
      settingsJson: JSON.stringify(settings),
      limits,
      limitsJson: JSON.stringify(limits),
      learnHomeRunning: this.deps.learn.homeRunning(),
      completedTaskCount: tasks.filter(task => task.status === 'completed').length,
      droppedTaskCount: tasks.filter(task => task.status === 'dropped').length,
      standaloneWorkerCount: workers.filter(worker => worker.taskId === null).length,
      messages: this.deps.orchestrator.conversation(),
      tasks,
      workers,
      learnTopics: this.deps.learn.listTopics(),
    }
  }
}
