import type { Message, Snapshot, StateDelta, Task, Worker } from './api.js'
import type { LearnTopic } from './learn.js'

export type DeltaResult = { status: 'applied'; snapshot: Snapshot } | { status: 'stale' } | { status: 'gap' }

export function messageKey(entry: Message): string {
  if (entry.role === 'user') return `u:${entry.inboxId}`
  return entry.role === 'event' ? `e:${entry.id}` : `o:${entry.turn.id}`
}

function messageSortAt(entry: Message): string {
  if (entry.role === 'orchestrator') return entry.turn.endedAt ?? entry.turn.startedAt
  return entry.at
}

function messageKind(entry: Message): 'event' | 'turn' | 'user' {
  if (entry.role === 'orchestrator') return 'turn'
  return entry.role
}

function messageId(entry: Message): number {
  if (entry.role === 'user') return entry.inboxId
  return entry.role === 'event' ? entry.id : entry.turn.id
}

export function compareMessages(a: Message, b: Message): number {
  const byTime = messageSortAt(a).localeCompare(messageSortAt(b))
  if (byTime !== 0) return byTime
  const byKind = messageKind(a).localeCompare(messageKind(b))
  return byKind !== 0 ? byKind : messageId(a) - messageId(b)
}

function compareTasks(a: Task, b: Task): number {
  const byUpdated = b.updatedAt.localeCompare(a.updatedAt)
  return byUpdated !== 0 ? byUpdated : b.id.localeCompare(a.id)
}

export function compareWorkers(a: Worker, b: Worker): number {
  const byCreated = b.createdAt.localeCompare(a.createdAt)
  return byCreated !== 0 ? byCreated : b.id.localeCompare(a.id)
}

function mergeKeyed<T>(
  current: readonly T[],
  keyOf: (item: T) => string,
  changes: { upserted?: readonly T[]; removed?: readonly string[]; compare?: (a: T, b: T) => number },
): T[] {
  const map = new Map<string, T>()
  for (const item of current) map.set(keyOf(item), item)
  for (const key of changes.removed ?? []) map.delete(key)
  for (const item of changes.upserted ?? []) map.set(keyOf(item), item)
  const merged = [...map.values()]
  return changes.compare ? merged.sort(changes.compare) : merged
}

export function mergeConversation(current: readonly Message[], incoming: readonly Message[]): Message[] {
  if (incoming.length === 0) return [...current]
  return mergeKeyed(current, messageKey, { upserted: incoming, compare: compareMessages })
}

export function mergeTasks(current: readonly Task[], incoming: readonly Task[]): Task[] {
  if (incoming.length === 0) return [...current]
  return mergeKeyed(current, task => task.id, { upserted: incoming, compare: compareTasks })
}

export function mergeWorkers(current: readonly Worker[], incoming: readonly Worker[]): Worker[] {
  if (incoming.length === 0) return [...current]
  return mergeKeyed(current, worker => worker.id, { upserted: incoming, compare: compareWorkers })
}

export function applyStateDelta(snapshot: Snapshot, delta: StateDelta): DeltaResult {
  if (delta.revision <= snapshot.revision) return { status: 'stale' }
  if (delta.prevRevision !== snapshot.revision) return { status: 'gap' }

  const conversation =
    delta.messages || delta.removedMessages
      ? mergeKeyed(snapshot.conversation, messageKey, {
          upserted: delta.messages,
          removed: delta.removedMessages,
          compare: compareMessages,
        })
      : snapshot.conversation

  const tasks =
    delta.tasks || delta.removedTasks
      ? mergeKeyed(snapshot.tasks, task => task.id, {
          upserted: delta.tasks,
          removed: delta.removedTasks,
          compare: compareTasks,
        })
      : snapshot.tasks

  const workers =
    delta.workers || delta.removedWorkers
      ? mergeKeyed(snapshot.workers, worker => worker.id, {
          upserted: delta.workers,
          removed: delta.removedWorkers,
          compare: compareWorkers,
        })
      : snapshot.workers

  const learnTopics =
    delta.learnTopics || delta.removedLearnTopics
      ? mergeKeyed<LearnTopic>(snapshot.learnTopics, topic => topic.id, {
          upserted: delta.learnTopics,
          removed: delta.removedLearnTopics,
        })
      : snapshot.learnTopics

  return {
    status: 'applied',
    snapshot: {
      ...snapshot,
      revision: delta.revision,
      orchestrator: delta.orchestrator ?? snapshot.orchestrator,
      settings: delta.settings ?? snapshot.settings,
      limits: delta.limits ?? snapshot.limits,
      conversation,
      tasks,
      completedTaskCount: delta.completedTaskCount ?? snapshot.completedTaskCount,
      droppedTaskCount: delta.droppedTaskCount ?? snapshot.droppedTaskCount,
      workers,
      standaloneWorkerCount: delta.standaloneWorkerCount ?? snapshot.standaloneWorkerCount,
      learnTopics,
      learnHomeRunning: delta.learnHomeRunning ?? snapshot.learnHomeRunning,
    },
  }
}
