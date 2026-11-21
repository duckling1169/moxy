import type { ReactNode } from 'react'

import type { Merge, Task, Worker } from '@contracts/api'
import { sharedEngine } from '@contracts/engines'
import { Markdown } from '@/components/markdown'
import { WorkerIcon } from '@/components/worker-icon'
import { api } from '@/lib/api'
import { clockTime, folderName } from '@/lib/format'
import { rowTone, STATUS_LABELS, TASK_STATUS_LABELS } from '@/lib/status'
import { fieldLabel, meta, mono, row, rowAside, rowLabel, rows, stack } from '@/lib/styles'
import { useFetched } from '@/lib/use-fetched'
import { cn } from '@/lib/utils'
import { ActivityLines, BODY, Head, modelLine, Placeholder, SUBTITLE, timing, useActivity } from './inspector-shared'
import type { InspectorProps } from './inspector-shared'

export { WorkerInspector } from './inspector-worker'

export function TaskInspector({ id, ...props }: InspectorProps & { id: string }) {
  const { data, error } = useFetched(signal => api.task(id, signal), [id, props.revision])
  if (!data || data.task.id !== id) return <Placeholder error={error} {...props} />
  const { task, workers, merges } = data
  return (
    <>
      <Head title={task.title} {...props}>
        <div className={SUBTITLE}>
          <WorkerIcon engine={sharedEngine(workers)} running={workers.some(worker => worker.status === 'in_progress')} small />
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
      </Head>
      <div className={BODY}>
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
