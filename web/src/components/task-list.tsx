import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

import type { Task, TaskStatus, Worker } from '@contracts/api'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { TaskEngines, WorkerIcon } from '@/components/worker-icon'
import { useStoredFlag } from '@/hooks/use-stored-state'
import type { Route } from '@/lib/route'
import { latestWorker, rowTone, STATUS_LABELS, TASK_STATUS_LABELS, workersByTask } from '@/lib/status'
import type { RowTone } from '@/lib/status'
import { rowLabel, rows } from '@/lib/styles'
import { cn } from '@/lib/utils'

const TASK_STATUSES: TaskStatus[] = ['in_progress', 'completed']

const SELECTED_CLASS: Record<RowTone | 'default', string> = {
  default: 'bg-accent',
  failed: 'bg-destructive/15 inset-ring-destructive dark:bg-destructive/20',
  cancelled: 'bg-faint/16 inset-ring-foreground/50 dark:bg-faint/20',
}

export function TaskList({
  tasks,
  workers,
  route,
  onNavigate,
}: {
  tasks: Task[]
  workers: Worker[]
  route: Route
  onNavigate: (route: Route) => void
}) {
  const byTask = workersByTask(workers)
  const standaloneWorkers = workers.filter(worker => !worker.taskId)
  if (tasks.length === 0 && standaloneWorkers.length === 0) {
    return (
      <nav className="flex-1 overflow-auto p-2 max-md:px-3" aria-label="Tasks">
        <EmptyState className="px-2 py-4" title="No tasks yet" description="Ask Moxy in chat to plan or start work." />
      </nav>
    )
  }
  return (
    <nav className="flex-1 space-y-2.5 overflow-auto p-2 max-md:px-2.5" aria-label="Tasks">
      {TASK_STATUSES.map(status => {
        const statusTasks = tasks.filter(task => task.status === status)
        return (
          <Section key={status} id={status} label={TASK_STATUS_LABELS[status]} count={statusTasks.length}>
            {statusTasks.map(task => {
              const taskWorkers = byTask.get(task.id) ?? []
              const latest = latestWorker(taskWorkers)
              const hasActiveWorker = taskWorkers.some(worker => worker.status === 'in_progress')
              return (
                <Row
                  key={task.id}
                  label={task.title}
                  tip={`${task.title} · ${TASK_STATUS_LABELS[status]}`}
                  icon={<TaskEngines workers={taskWorkers} />}
                  tone={status === 'in_progress' && !hasActiveWorker && latest ? rowTone(latest.status) : null}
                  selected={route.kind === 'task' && route.id === task.id}
                  onOpen={() => onNavigate({ kind: 'task', id: task.id })}
                />
              )
            })}
          </Section>
        )
      })}
      {standaloneWorkers.length > 0 && (
        <Section id="standalone-workers" label="Standalone workers" count={standaloneWorkers.length}>
          {standaloneWorkers.map(worker => (
            <Row
              key={worker.id}
              label={worker.title}
              tip={`${worker.title} · ${STATUS_LABELS[worker.status]}`}
              icon={<WorkerIcon engine={worker.engine} running={worker.status === 'in_progress'} />}
              tone={rowTone(worker.status)}
              selected={route.kind === 'worker' && route.id === worker.id}
              onOpen={() => onNavigate({ kind: 'worker', id: worker.id })}
            />
          ))}
        </Section>
      )}
    </nav>
  )
}

function Section({ id, label, count, children }: { id: string; label: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useStoredFlag(`section:${id}`, true)
  return (
    <div>
      <Button variant="ghost" className="w-full px-1.5 py-1 max-md:min-h-11" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />
        <SectionTitle as="span">{label}</SectionTitle>
        <Text size="2xs" tone="faint" weight="medium" className="ml-auto tabular-nums">
          {count}
        </Text>
      </Button>
      {open &&
        (count > 0 ? (
          <div className={rows}>{children}</div>
        ) : (
          <Text as="div" size="xs" tone="faint" className="px-2 py-1">
            None
          </Text>
        ))}
    </div>
  )
}

function Row({
  label,
  tip,
  icon,
  tone,
  selected,
  onOpen,
}: {
  label: string
  tip: string
  icon: ReactNode
  tone: RowTone | null
  selected?: boolean
  onOpen: () => void
}) {
  return (
    <Button
      variant="row"
      size="row"
      tone={tone ?? 'default'}
      className={cn(selected && SELECTED_CLASS[tone ?? 'default'])}
      title={tip}
      aria-current={selected || undefined}
      onClick={onOpen}
    >
      {icon}
      <span className={rowLabel}>{label}</span>
    </Button>
  )
}
