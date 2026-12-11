import type { Task, Worker } from '@contracts/api'
import { DETAILS_BODY, DETAILS_SUBTITLE, DetailsHead, DetailsPlaceholder } from '@/components/details'
import type { DetailsProps } from '@/components/details'
import { Markdown } from '@/components/markdown'
import { TimelineRow, WorkerCard } from '@/components/task-timeline'
import { TaskNotes } from '@/components/task-notes'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Clamped } from '@/components/ui/clamped'
import { Disclosure } from '@/components/ui/disclosure'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { folderName } from '@/lib/format'
import { TASK_STATUS_LABELS } from '@/lib/status'
import { meta, rows, stack } from '@/lib/styles'
import { currentWorker, TASK_BADGE_LABELS, taskBadges, timeline } from '@/lib/task-state'
import type { TaskBadge } from '@/lib/task-state'
import { cn } from '@/lib/utils'

const BADGE_TONES = { working: 'success', needsYou: 'warning', paused: 'warning', failed: 'destructive' } as const

export function TaskDetails({ id, ...props }: DetailsProps & { id: string }) {
  const { data, error, reload } = useFetched(signal => api.task(id, signal), [id, props.revision])
  if (!data || data.task.id !== id) return <DetailsPlaceholder error={error} onRetry={reload} {...props} />
  const { task, workers, merges } = data
  const entries = timeline(workers, merges)
  const current = currentWorker(entries)
  const open = (worker: Worker) => props.onNavigate({ kind: 'worker', id: worker.id })
  return (
    <>
      <DetailsHead title={task.title} {...props}>
        {task.repoRoot && (
          <div className={DETAILS_SUBTITLE}>
            <Text size="xs" tone="muted" mono className="truncate" title={task.repoRoot}>
              {folderName(task.repoRoot)}
            </Text>
          </div>
        )}
      </DetailsHead>
      <div className={DETAILS_BODY}>
        <StatusLine task={task} badges={taskBadges(task, workers, merges)} onOpenTask={id => props.onNavigate({ kind: 'task', id })} />
        {current && <WorkerCard entry={current} onOpen={() => open(current.worker)} />}
        {task.howToTry && <Delivery task={task} />}
        <Testing text={task.testing} />
        <div>
          <SectionTitle as="h3" className="mb-1">
            Timeline
          </SectionTitle>
          {entries.length ? (
            <div className={rows}>
              {entries.map(entry => (
                <TimelineRow key={entry.worker.id} entry={entry} onOpen={() => open(entry.worker)} />
              ))}
            </div>
          ) : (
            <EmptyState description="No workers." />
          )}
        </div>
        <Folded label="Plan" text={task.plan} />
        <TaskNotes key={id} taskId={id} notes={data.noteRefs} nextOffset={data.noteRefsNextOffset} />
      </div>
    </>
  )
}

function StatusLine({ task, badges, onOpenTask }: { task: Task; badges: TaskBadge[]; onOpenTask: (id: string) => void }) {
  return (
    <div className={stack} aria-label="Task state" role="group">
      <div className={cn(meta, 'gap-1.5')}>
        <Text size="sm" weight="semibold">
          {TASK_STATUS_LABELS[task.status]}
        </Text>
        {badges.map(badge => (
          <Badge key={badge} tone={BADGE_TONES[badge]}>
            {TASK_BADGE_LABELS[badge]}
          </Badge>
        ))}
      </div>
      {task.statusReason && (
        <Text as="div" size="xs" tone="muted">
          {task.statusReason}
        </Text>
      )}
      {task.replacedBy && (
        <Button variant="link" size="sm" className="self-start" onClick={() => onOpenTask(task.replacedBy ?? '')}>
          Replaced by task {task.replacedBy}
        </Button>
      )}
      {task.waitingOn && (
        <Text as="div" size="xs" tone="muted" className="truncate" title={task.waitingOn}>
          Waiting on: {task.waitingOn}
        </Text>
      )}
    </div>
  )
}

function Delivery({ task }: { task: Task }) {
  return (
    <div className={cn(stack, '-mx-2.5 rounded-md bg-background p-2.5 inset-ring inset-ring-border')}>
      <SectionTitle as="h3">How to try it</SectionTitle>
      <Markdown text={task.howToTry ?? ''} />
      {task.revision && (
        <div className={meta}>
          <Text size="xs" tone="muted" mono>
            {task.revision.slice(0, 7)}
          </Text>
        </div>
      )}
    </div>
  )
}

function Testing({ text }: { text: string }) {
  return (
    <div>
      <SectionTitle as="h3" className="mb-1">
        Testing
      </SectionTitle>
      {text.trim() ? (
        <Clamped>
          <Markdown text={text} />
        </Clamped>
      ) : (
        <Text as="div" size="xs" tone="faint">
          Nothing recorded yet.
        </Text>
      )}
    </div>
  )
}

function Folded({ label, text }: { label: string; text: string }) {
  if (!text.trim()) return null
  return (
    <Disclosure label={label}>
      <Markdown text={text} />
    </Disclosure>
  )
}
