import type { Task, TaskStatus, TurnStatus, Worker } from '@contracts/api'
import { taskBadges } from '@/lib/task-state'

export const STATUS_LABELS: Record<TurnStatus, string> = {
  in_progress: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  in_progress: 'Active',
  on_hold: 'On hold',
  completed: 'Done',
  dropped: 'Dropped',
}

export type RowTone = 'failed' | 'needsYou' | 'cancelled'

export function rowTone(status: TurnStatus): RowTone | null {
  if (status === 'failed') return 'failed'
  if (status === 'cancelled') return 'cancelled'
  return null
}

export function taskRowTone(task: Task, workers: Worker[]): RowTone | null {
  const badges = taskBadges(task, workers)
  if (badges.includes('failed')) return 'failed'
  return badges.includes('needsYou') ? 'needsYou' : null
}

export function workersByTask(workers: Worker[]): Map<string, Worker[]> {
  const byTask = new Map<string, Worker[]>()
  for (const worker of workers) {
    if (!worker.taskId) continue
    byTask.set(worker.taskId, [...(byTask.get(worker.taskId) ?? []), worker])
  }
  return byTask
}
