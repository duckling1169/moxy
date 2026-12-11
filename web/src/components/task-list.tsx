import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import type { ClosedTaskStatus, Snapshot, TaskStatus } from '@contracts/api'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SidebarSection } from '@/components/ui/sidebar-section'
import { Text } from '@/components/ui/text'
import { TaskEngines, WorkerIcon } from '@/components/worker-icon'
import type { Route } from '@/lib/route'
import { rowTone, STATUS_LABELS, TASK_STATUS_LABELS, taskRowTone, workersByTask } from '@/lib/status'
import type { RowTone } from '@/lib/status'
import { rowLabel, selectedItem } from '@/lib/styles'
import { cn } from '@/lib/utils'

const TASK_STATUSES: TaskStatus[] = ['in_progress', 'on_hold', 'completed', 'dropped']
const CLOSED_STATUSES: ClosedTaskStatus[] = ['completed', 'dropped']
const OPTIONAL_STATUSES: TaskStatus[] = ['on_hold', 'dropped']

type ClosedPaging = { loaded: boolean; hasMore: boolean; loading: boolean; load: () => void }
type StandalonePaging = { hasMore: boolean; loading: boolean; loadMore: () => void }

export function TaskList({
  snapshot,
  closedTasks,
  standaloneWorkers: standalonePaging,
  offline,
  route,
  onNavigate,
}: {
  snapshot: Pick<Snapshot, 'tasks' | 'completedTaskCount' | 'droppedTaskCount' | 'workers' | 'standaloneWorkerCount'>
  closedTasks: Record<ClosedTaskStatus, ClosedPaging>
  standaloneWorkers: StandalonePaging
  offline: boolean
  route: Route
  onNavigate: (route: Route) => void
}) {
  const { tasks, workers, standaloneWorkerCount: standaloneCount } = snapshot
  const { completedTaskCount, droppedTaskCount } = snapshot
  const closedCounts = { completed: completedTaskCount, dropped: droppedTaskCount }
  const navRef = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [openClosed, setOpenClosed] = useState<Record<ClosedTaskStatus, boolean>>({ completed: false, dropped: false })

  useEffect(() => {
    const element = navRef.current
    if (!element) return
    const update = () => setVisible(element.clientWidth > 0 && element.clientHeight > 0)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const openers = useMemo(
    () => ({
      completed: () => setOpenClosed(current => ({ ...current, completed: true })),
      dropped: () => setOpenClosed(current => ({ ...current, dropped: true })),
    }),
    [],
  )

  useEffect(() => {
    for (const status of CLOSED_STATUSES) {
      const paging = closedTasks[status]
      if (
        visible &&
        openClosed[status] &&
        !paging.loaded &&
        (status === 'completed' ? completedTaskCount : droppedTaskCount) > 0 &&
        !paging.loading &&
        !offline
      )
        paging.load()
    }
  }, [visible, openClosed, closedTasks, completedTaskCount, droppedTaskCount, offline])

  const byTask = workersByTask(workers)
  const standaloneWorkers = workers.filter(worker => !worker.taskId)
  const totalTasks =
    tasks.length + CLOSED_STATUSES.reduce((sum, status) => sum + (closedTasks[status].loaded ? 0 : closedCounts[status]), 0)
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
        const closed = status === 'completed' || status === 'dropped' ? status : null
        const paging = closed ? closedTasks[closed] : null
        const count = closed ? Math.max(closedCounts[closed], statusTasks.length) : statusTasks.length
        if (count === 0 && OPTIONAL_STATUSES.includes(status)) return null
        return (
          <SidebarSection
            key={status}
            storageKey={`section:${status}`}
            defaultOpen={status !== 'dropped'}
            label={TASK_STATUS_LABELS[status]}
            count={count}
            onOpen={closed ? openers[closed] : undefined}
          >
            {paging && !paging.loaded && paging.loading && statusTasks.length === 0 && (
              <Text as="div" size="xs" tone="faint" className="px-2 py-1">
                Loading…
              </Text>
            )}
            {statusTasks.map(task => {
              const taskWorkers = byTask.get(task.id) ?? []
              return (
                <Row
                  key={task.id}
                  label={task.title}
                  tip={`${task.title} · ${TASK_STATUS_LABELS[status]}`}
                  icon={<TaskEngines workers={taskWorkers} />}
                  tone={taskRowTone(task, taskWorkers)}
                  selected={route.kind === 'task' && route.id === task.id}
                  onOpen={() => onNavigate({ kind: 'task', id: task.id })}
                />
              )
            })}
            {paging?.loaded && paging.hasMore && (
              <Button variant="ghost" size="sm" className="w-full" disabled={offline || paging.loading} onClick={paging.load}>
                {paging.loading ? 'Loading…' : 'Load more'}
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
      className={cn(selected && selectedItem)}
      title={tip}
      aria-current={selected || undefined}
      onClick={onOpen}
    >
      {icon}
      <span className={rowLabel}>{label}</span>
    </Button>
  )
}
