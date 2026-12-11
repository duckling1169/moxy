import type { Worker, WorkerActivity } from '@contracts/api'
import { Text } from '@/components/ui/text'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { clockTime } from '@/lib/format'
import { meta } from '@/lib/styles'
import { cn } from '@/lib/utils'

const ACTIVITY_REFRESH_MS = 10_000

export function ActivityLines({ worker, activity, className }: { worker: Worker; activity: WorkerActivity | null; className?: string }) {
  if (!activity) return null
  const step = worker.status === 'in_progress' ? activity.step : null
  const count = activity.changedFiles.length
  if (!step && !count) return null
  return (
    <span className={cn(meta, 'min-w-0 flex-col items-stretch gap-0.5', className)}>
      {step && (
        <span className="truncate" title={`${step.text} · ${clockTime(step.at)}`}>
          Now: <Text size="xs">{step.text}</Text>
        </span>
      )}
      {count > 0 && (
        <span className="truncate" title={activity.changedFiles.join('\n')}>
          {count === 1 ? '1 file changed' : `${count} files changed`}
        </span>
      )}
    </span>
  )
}

export function useActivity(worker: Worker): WorkerActivity | null {
  const running = worker.status === 'in_progress'
  const { data } = useFetched(
    signal => api.activity(worker.id, signal),
    [worker.id, worker.status, worker.turnCount],
    running ? ACTIVITY_REFRESH_MS : null,
  )
  return data
}
