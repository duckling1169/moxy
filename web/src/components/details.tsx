import { ArrowLeft, X } from 'lucide-react'
import type { ReactNode } from 'react'

import type { Merge, Task, Worker, WorkerActivity } from '@contracts/api'
import { sharedEngine } from '@contracts/engines'
import { engineName } from '@/components/engine-icon'
import { Markdown } from '@/components/markdown'
import { WorkerIcon } from '@/components/worker-icon'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { clockTime, elapsed, folderName } from '@/lib/format'
import type { Selection } from '@/lib/selection'
import { rowTone, STATUS_LABELS, TASK_STATUS_LABELS } from '@/lib/status'
import { errorText, fieldLabel, ghost, meta, mono, row, rowAside, rowLabel, rows, stack } from '@/lib/styles'
import { cn } from '@/lib/utils'

const ACTIVITY_REFRESH_MS = 10_000

export const DETAILS_SUBTITLE = cn(meta, 'gap-1.5')
export const DETAILS_BODY = 'flex flex-1 flex-col gap-4 overflow-auto px-4 py-3.5'

export type DetailsProps = {
  revision: number
  offline: boolean
  onSelect: (selection: Selection) => void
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
          Now: <span className="text-foreground">{step.text}</span>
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

export function timing(worker: Worker): string {
  const started = `Started ${clockTime(worker.createdAt)}`
  if (worker.status !== 'in_progress') return started
  const turn = worker.turnCount > 1 ? `turn ${worker.turnCount} running` : 'running'
  return `${started} · ${turn} ${elapsed(worker.turnStartedAt, null)}`
}

export function DetailsHead({
  title,
  children,
  onBack,
  onClose,
}: { title: string; children?: ReactNode } & Pick<DetailsProps, 'onBack' | 'onClose'>) {
  return (
    <div className="flex flex-col gap-1 border-b py-3 pr-3.5 pl-4">
      <div className="flex items-start gap-1.5">
        <button className={cn(ghost, 'md:hidden')} type="button" aria-label="Back" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </button>
        <span className="min-w-0 flex-1 pt-0.75 text-[15px] leading-[1.35] font-semibold">{title}</span>
        <button className={cn(ghost, 'max-md:hidden')} type="button" aria-label="Close details" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      {children}
    </div>
  )
}

export function DetailsPlaceholder({ error, ...props }: DetailsProps & { error: string | null }) {
  return (
    <>
      <DetailsHead title="" {...props} />
      <div className={DETAILS_BODY}>{error ? <div className={errorText}>{error}</div> : <div className="text-faint">Loading…</div>}</div>
    </>
  )
}

export function TaskDetails({ id, ...props }: DetailsProps & { id: string }) {
  const { data, error } = useFetched(signal => api.task(id, signal), [id, props.revision])
  if (!data || data.task.id !== id) return <DetailsPlaceholder error={error} {...props} />
  const { task, workers, merges } = data
  return (
    <>
      <DetailsHead title={task.title} {...props}>
        <div className={DETAILS_SUBTITLE}>
          <WorkerIcon engine={sharedEngine(workers)} running={task.status === 'in_progress'} small />
          <span>{TASK_STATUS_LABELS[task.status]}</span>
          {task.repoRoot && (
            <>
              <span aria-hidden="true">·</span>
              <span className={mono} title={task.repoRoot}>
                {folderName(task.repoRoot)}
              </span>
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
          <div className={fieldLabel}>Workers</div>
          {workers.length ? (
            <div className={rows}>
              {workers.map(worker => (
                <WorkerSummary key={worker.id} worker={worker} onOpen={() => props.onSelect({ kind: 'worker', id: worker.id })} />
              ))}
            </div>
          ) : (
            <div className="text-faint">No workers.</div>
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
    <button
      className={cn(row(rowTone(worker.status)), 'flex-col items-stretch gap-0.5')}
      type="button"
      title={`${worker.title} · ${STATUS_LABELS[worker.status]}`}
      onClick={onOpen}
    >
      <span className="flex min-w-0 items-center gap-2">
        <WorkerIcon engine={worker.engine} running={worker.status === 'in_progress'} />
        <span className={rowLabel}>{worker.title}</span>
        <span className={rowAside}>{STATUS_LABELS[worker.status]}</span>
      </span>
      <span className={cn(meta, 'pl-6')}>
        <span>{modelLine(worker)}</span>
        <span>{timing(worker)}</span>
      </span>
      <ActivityLines worker={worker} activity={activity} className="pl-6" />
    </button>
  )
}

function Delivery({ task }: { task: Task }) {
  return (
    <div className={cn(stack, 'rounded-md border bg-background px-3 py-2.5')}>
      <div className={fieldLabel}>How to try it</div>
      <Markdown text={task.howToTry ?? ''} />
      {(task.revision || task.supersededBy) && (
        <div className={meta}>
          {task.revision && <span className={mono}>{task.revision.slice(0, 7)}</span>}
          {task.supersededBy && (
            <span title={`A later task changed the same repository at ${task.supersededBy}`}>Includes later changes</span>
          )}
        </div>
      )}
    </div>
  )
}

function Merges({ merges }: { merges: Merge[] }) {
  return (
    <div>
      <div className={fieldLabel}>Merges</div>
      <div className={cn(stack, 'text-xs')}>
        {[...merges].reverse().map(merge => (
          <div key={merge.id} className="flex items-baseline gap-2">
            <span className="flex-none text-faint tabular-nums">{clockTime(merge.startedAt)}</span>
            <span className={cn((merge.status === 'failed' || merge.status === 'cancelled') && 'text-destructive')}>
              {mergeText(merge)}
            </span>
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
        Merged {merge.branch} into {into} at <span className={mono}>{merge.revision?.slice(0, 7)}</span>
      </>
    )
  if (merge.status === 'in_progress') return `Merging ${merge.branch} into ${into}`
  return `${merge.status === 'failed' ? 'Failed' : 'Cancelled'}: ${merge.error ?? 'no reason given'}`
}

function Field({ label, text }: { label: string; text: string }) {
  if (!text.trim()) return null
  return (
    <div>
      <div className={fieldLabel}>{label}</div>
      <Markdown text={text} />
    </div>
  )
}
