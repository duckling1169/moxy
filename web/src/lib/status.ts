import type { TaskStatus, TurnStatus, Worker } from '@contracts/api'

export const STATUS_LABELS: Record<TurnStatus, string> = {
  in_progress: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  in_progress: 'In progress',
  completed: 'Completed',
}

export type RowTone = 'failed' | 'cancelled'

export function rowTone(status: TurnStatus): RowTone | null {
  if (status === 'failed') return 'failed'
  if (status === 'cancelled') return 'cancelled'
  return null
}

export function latestWorker(workers: Worker[]): Worker | null {
  return workers.reduce<Worker | null>((latest, worker) => (!latest || worker.createdAt > latest.createdAt ? worker : latest), null)
}

export function workersByTask(workers: Worker[]): Map<string, Worker[]> {
  const byTask = new Map<string, Worker[]>()
  for (const worker of workers) {
    if (!worker.taskId) continue
    byTask.set(worker.taskId, [...(byTask.get(worker.taskId) ?? []), worker])
  }
  return byTask
}
