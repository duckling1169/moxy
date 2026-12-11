import type { Merge, Task, Worker } from '@contracts/api'

export type TaskBadge = 'working' | 'needsYou' | 'paused' | 'failed'

export const TASK_BADGE_LABELS: Record<TaskBadge, string> = {
  working: 'Working',
  needsYou: 'Needs you',
  paused: 'Paused (limits)',
  failed: 'Worker failed',
}

export type TimelineEntry = { worker: Worker; merges: Merge[]; at: string }

const time = (iso: string) => Date.parse(iso)

function lastActivity(worker: Worker, merges: readonly Merge[]): string {
  const times = [worker.endedAt ?? worker.turnStartedAt, ...merges.map(merge => merge.endedAt ?? merge.startedAt)]
  return times.reduce((latest, next) => (time(next) > time(latest) ? next : latest))
}

export function timeline(workers: readonly Worker[], merges: readonly Merge[]): TimelineEntry[] {
  return workers
    .map(worker => {
      const own = merges.filter(merge => merge.workerId === worker.id).sort((a, b) => time(b.startedAt) - time(a.startedAt))
      return { worker, merges: own, at: lastActivity(worker, own) }
    })
    .sort((a, b) => Number(b.worker.status === 'in_progress') - Number(a.worker.status === 'in_progress') || time(b.at) - time(a.at))
}

export function currentWorker(entries: readonly TimelineEntry[]): TimelineEntry | null {
  return entries[0] ?? null
}

export function taskBadges(task: Task, workers: readonly Worker[], merges: readonly Merge[] = []): TaskBadge[] {
  if (task.status !== 'in_progress') return []
  const current = currentWorker(timeline(workers, merges))?.worker
  const badges: TaskBadge[] = []
  if (current?.status === 'in_progress') badges.push('working')
  if (task.waitingOn) badges.push('needsYou')
  if (current && current.status !== 'in_progress' && current.limited) badges.push('paused')
  else if (current?.status === 'failed') badges.push('failed')
  return badges
}
