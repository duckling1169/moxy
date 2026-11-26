import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import type { Snapshot, TaskStatus } from '@contracts/api'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SidebarSection } from '@/components/ui/sidebar-section'
import { Text } from '@/components/ui/text'
import { TaskEngines, WorkerIcon } from '@/components/worker-icon'
import type { Route } from '@/lib/route'
import { latestWorker, rowTone, STATUS_LABELS, TASK_STATUS_LABELS, workersByTask } from '@/lib/status'
import type { RowTone } from '@/lib/status'
import { rowLabel } from '@/lib/styles'
import { cn } from '@/lib/utils'

const TASK_STATUSES: TaskStatus[] = ['in_progress', 'completed']

const SELECTED_CLASS: Record<RowTone | 'default', string> = {
  default: 'bg-accent',
  failed: 'bg-destructive/15 inset-ring-destructive dark:bg-destructive/20',
  cancelled: 'bg-faint/16 inset-ring-foreground/50 dark:bg-faint/20',
}

type CompletedPaging = { loaded: boolean; hasMore: boolean; loading: boolean; load: () => void }
type StandalonePaging = { hasMore: boolean; loading: boolean; loadMore: () => void }

export function TaskList({
  snapshot,
  completedTasks,
  standaloneWorkers: standalonePaging,
  offline,
  route,
  onNavigate,
}: {
  snapshot: Pick<Snapshot, 'tasks' | 'completedTaskCount' | 'workers' | 'standaloneWorkerCount'>
  completedTasks: CompletedPaging
  standaloneWorkers: StandalonePaging
  offline: boolean
  route: Route
  onNavigate: (route: Route) => void
}) {
  const { tasks, completedTaskCount: completedCount, workers, standaloneWorkerCount: standaloneCount } = snapshot
  const navRef = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [completedSectionOpen, setCompletedSectionOpen] = useState(false)

  useEffect(() => {
    const element = navRef.current
    if (!element) return
    const update = () => setVisible(element.clientWidth > 0 && element.clientHeight > 0)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const onCompletedOpen = useCallback(() => setCompletedSectionOpen(true), [])

  useEffect(() => {
    if (visible && completedSectionOpen && !completedTasks.loaded && completedCount > 0 && !completedTasks.loading && !offline) {
      completedTasks.load()
    }
  }, [visible, completedSectionOpen, completedTasks, completedCount, offline])

  const byTask = workersByTask(workers)
  const standaloneWorkers = workers.filter(worker => !worker.taskId)
  const totalTasks = tasks.length + (completedTasks.loaded ? 0 : completedCount)
  const totalStandalone = Math.max(standaloneCount, standaloneWorkers.length)

  if (totalTasks === 0 && totalStandalone === 0) {
    return (
      <nav ref={navRef} className="flex-1 overflow-auto p-2 max-md:px-3" aria-label="Tasks">
        <EmptyState className="px-2 py-4" title="No tasks yet" description="Ask Moxy in chat to plan or start work." />
      </nav>
    )
  }
  return (
    <nav ref={navRef} className="flex-1 space-y-2.5 overflow-auto p-2 max-md:px-2.5" aria-label="Tasks">
      {TASK_STATUSES.map(status => {
        const statusTasks = tasks.filter(task => task.status === status)
        const count = status === 'completed' ? Math.max(completedCount, statusTasks.length) : statusTasks.length
        return (
          <SidebarSection
            key={status}
            storageKey={`section:${status}`}
            label={TASK_STATUS_LABELS[status]}
            count={count}
            onOpen={status === 'completed' ? onCompletedOpen : undefined}
          >
            {status === 'completed' && !completedTasks.loaded && completedTasks.loading && statusTasks.length === 0 && (
              <Text as="div" size="xs" tone="faint" className="px-2 py-1">
                Loading…
              </Text>
            )}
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
            {status === 'completed' && completedTasks.loaded && completedTasks.hasMore && (
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                disabled={offline || completedTasks.loading}
                onClick={completedTasks.load}
              >
                {completedTasks.loading ? 'Loading…' : 'Load more'}
              </Button>
            )}
          </SidebarSection>
        )
      })}
      {totalStandalone > 0 && (
        <SidebarSection storageKey="section:standalone-workers" label="Standalone workers" count={totalStandalone}>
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
          {standalonePaging.hasMore && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              disabled={offline || standalonePaging.loading}
              onClick={standalonePaging.loadMore}
            >
              {standalonePaging.loading ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </SidebarSection>
      )}
    </nav>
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
