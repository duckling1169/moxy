import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

import type { Merge, Task, Worker, WorkerActivity } from '@contracts/api'
import { engineName } from '@/components/engine-icon'
import { Markdown } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import { Elapsed } from '@/components/ui/elapsed'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelHeader } from '@/components/ui/panel-header'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { TaskEngines, WorkerIcon } from '@/components/worker-icon'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { clockTime, folderName } from '@/lib/format'
import type { Route } from '@/lib/route'
import { rowTone, STATUS_LABELS, TASK_STATUS_LABELS } from '@/lib/status'
import { meta, rowLabel, rows, stack } from '@/lib/styles'
import { cn } from '@/lib/utils'

const ACTIVITY_REFRESH_MS = 10_000

export const DETAILS_SUBTITLE = cn(meta, 'gap-1.5')
export const DETAILS_BODY = 'flex flex-1 flex-col gap-4 overflow-auto px-4 py-3.5'

export type DetailsProps = {
  revision: number
  offline: boolean
  onNavigate: (route: Route) => void
  onBack: () => void
  onClose: () => void
  onError: (message: string) => void
}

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

export function modelLine(worker: Worker): string {
  return [engineName(worker.engine), worker.model, worker.effort].filter(Boolean).join(' · ')
}

export function WorkerTiming({ worker }: { worker: Worker }) {
  const started = `Started ${clockTime(worker.createdAt)}`
  if (worker.status !== 'in_progress') return <span title={worker.createdAt}>{started}</span>
  const turn = worker.turnCount > 1 ? `turn ${worker.turnCount} running` : 'running'
  return (
    <span title={worker.createdAt}>
      {started} · {turn} <Elapsed from={worker.turnStartedAt} />
    </span>
  )
}

export function DetailsHead({
  title,
  children,
  onBack,
  onClose,
}: { title: string; children?: ReactNode } & Pick<DetailsProps, 'onBack' | 'onClose'>) {
  return (
    <PanelHeader title={title} as="h2" onBack={onBack} backMobileOnly onClose={onClose} closeLabel="Close details" closeDesktopOnly>
      {children}
    </PanelHeader>
  )
}

export function DetailsPlaceholder({ error, onRetry, ...props }: DetailsProps & { error: string | null; onRetry?: () => void }) {
  return (
    <>
      <DetailsHead title="" {...props} />
      <div className={DETAILS_BODY}>
        {error ? (
          <div className={stack}>
            <Text as="div" tone="destructive" className="whitespace-pre-wrap" role="alert">
              {error}
            </Text>
            {onRetry && (
              <div>
                <Button variant="outline" size="sm" disabled={props.offline} onClick={onRetry}>
                  Retry
                </Button>
              </div>
            )}
          </div>
        ) : (
          <Text as="div" tone="faint">
            Loading…
          </Text>
        )}
      </div>
    </>
  )
}

export function TaskDetails({ id, ...props }: DetailsProps & { id: string }) {
  const { data, error, reload } = useFetched(signal => api.task(id, signal), [id, props.revision])
  if (!data || data.task.id !== id) return <DetailsPlaceholder error={error} onRetry={reload} {...props} />
  const { task, workers, merges } = data
  return (
    <>
      <DetailsHead title={task.title} {...props}>
        <div className={DETAILS_SUBTITLE}>
          <TaskEngines workers={workers} small />
          <span>{TASK_STATUS_LABELS[task.status]}</span>
          {task.repoRoot && (
            <>
              <span aria-hidden="true">·</span>
              <Text size="xs" tone="muted" mono title={task.repoRoot}>
                {folderName(task.repoRoot)}
              </Text>
            </>
          )}
        </div>
      </DetailsHead>
      <div className={DETAILS_BODY}>
        {task.howToTry && <Delivery task={task} />}
        <Field label="Plan" text={task.plan} />
        <Field label="Notes" text={task.notes} />
        <Field label="Testing" text={task.testing} />
        <div>
          <SectionTitle as="h3" className="mb-1">
            Workers
          </SectionTitle>
          {workers.length ? (
            <div className={rows}>
              {workers.map(worker => (
                <WorkerSummary key={worker.id} worker={worker} onOpen={() => props.onNavigate({ kind: 'worker', id: worker.id })} />
              ))}
            </div>
          ) : (
            <EmptyState description="No workers." />
          )}
        </div>
        {merges.length > 0 && <Merges merges={merges} />}
      </div>
    </>
  )
}

function WorkerSummary({ worker, onOpen }: { worker: Worker; onOpen: () => void }) {
  const activity = useActivity(worker)
  return (
    <Button
      variant="row"
      size="row"
      tone={rowTone(worker.status) ?? 'default'}
      className="flex-col items-stretch gap-0.5 py-2"
      title={`${worker.title} · ${STATUS_LABELS[worker.status]}`}
      onClick={onOpen}
    >
      <span className="flex min-w-0 items-center gap-2">
        <WorkerIcon engine={worker.engine} running={worker.status === 'in_progress'} />
        <span className={rowLabel}>{worker.title}</span>
        <Text size="xs" tone="faint" className="flex-none whitespace-nowrap">
          {STATUS_LABELS[worker.status]}
        </Text>
        <ChevronRight className="size-3.5 shrink-0 text-faint" aria-hidden="true" />
      </span>
      <span className={cn(meta, 'pl-6')}>
        <span>{modelLine(worker)}</span>
        <WorkerTiming worker={worker} />
      </span>
      <ActivityLines worker={worker} activity={activity} className="pl-6" />
    </Button>
  )
}

function Delivery({ task }: { task: Task }) {
  return (
    <div className={cn(stack, 'rounded-md border bg-background px-3 py-2.5')}>
      <SectionTitle as="h3">How to try it</SectionTitle>
      <Markdown text={task.howToTry ?? ''} />
      {(task.revision || task.supersededBy) && (
        <div className={meta}>
          {task.revision && (
            <Text size="xs" tone="muted" mono>
              {task.revision.slice(0, 7)}
            </Text>
          )}
          {task.supersededBy && (
            <span title={`A later task changed the same repository at ${task.supersededBy}`}>Includes later changes</span>
          )}
        </div>
      )}
    </div>
  )
}

function mergeTone(status: Merge['status']): 'destructive' | 'faint' | 'default' {
  if (status === 'failed') return 'destructive'
  if (status === 'cancelled') return 'faint'
  return 'default'
}

function Merges({ merges }: { merges: Merge[] }) {
  return (
    <div>
      <SectionTitle as="h3" className="mb-1">
        Merges
      </SectionTitle>
      <div className={cn(stack, 'text-xs')}>
        {[...merges].reverse().map(merge => (
          <div key={merge.id} className="flex items-baseline gap-2">
            <Text size="xs" tone="faint" className="flex-none tabular-nums">
              {clockTime(merge.startedAt)}
            </Text>
            <Text size="xs" tone={mergeTone(merge.status)}>
              {mergeText(merge)}
            </Text>
          </div>
        ))}
      </div>
    </div>
  )
}

function mergeText(merge: Merge): ReactNode {
  const into = folderName(merge.repoRoot)
  if (merge.status === 'completed')
    return (
      <>
        Merged {merge.branch} into {into} at{' '}
        <Text size="xs" mono>
          {merge.revision?.slice(0, 7)}
        </Text>
      </>
    )
  if (merge.status === 'in_progress') return `Merging ${merge.branch} into ${into}`
  return `${merge.status === 'failed' ? 'Failed' : 'Cancelled'}: ${merge.error ?? 'no reason given'}`
}

function Field({ label, text }: { label: string; text: string }) {
  if (!text.trim()) return null
  return (
    <div>
      <SectionTitle as="h3" className="mb-1">
        {label}
      </SectionTitle>
      <Markdown text={text} />
    </div>
  )
}
