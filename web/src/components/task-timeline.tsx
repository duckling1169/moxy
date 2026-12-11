import { ChevronRight } from 'lucide-react'

import type { Merge, TurnStatus, Worker } from '@contracts/api'
import { ModelLabel } from '@/components/model-label'
import { Button } from '@/components/ui/button'
import { Elapsed } from '@/components/ui/elapsed'
import { Text } from '@/components/ui/text'
import { ActivityLines, useActivity } from '@/components/worker-activity'
import { WorkerIcon } from '@/components/worker-icon'
import { clockTime, elapsed } from '@/lib/format'
import { rowTone, STATUS_LABELS } from '@/lib/status'
import type { TimelineEntry } from '@/lib/task-state'
import { meta, rowLabel } from '@/lib/styles'
import { cn } from '@/lib/utils'

type TextTone = 'success' | 'destructive' | 'faint' | 'muted'

const STATUS_TONES: Record<TurnStatus, TextTone> = { in_progress: 'success', failed: 'destructive', cancelled: 'faint', completed: 'muted' }

function WorkerWhen({ worker, at }: { worker: Worker; at: string }) {
  if (worker.status === 'in_progress') {
    return (
      <span>
        {worker.turnCount > 1 && `Turn ${worker.turnCount} `}Running <Elapsed from={worker.turnStartedAt} />
      </span>
    )
  }
  return (
    <span>
      <time dateTime={at}>{clockTime(at)}</time>
      {worker.endedAt && <> · {elapsed(worker.turnStartedAt, worker.endedAt)}</>}
    </span>
  )
}

function StatusText({ worker }: { worker: Worker }) {
  return (
    <Text size="xs" tone={STATUS_TONES[worker.status]} className="flex-none whitespace-nowrap">
      {worker.limited && worker.status !== 'in_progress' ? 'Stopped on limit' : STATUS_LABELS[worker.status]}
    </Text>
  )
}

const MERGE_TONES: Record<Merge['status'], TextTone> = {
  completed: 'muted',
  in_progress: 'muted',
  failed: 'destructive',
  cancelled: 'faint',
}

function mergeText(merge: Merge): string {
  if (merge.status === 'completed') return 'Merged'
  if (merge.status === 'in_progress') return 'Merging'
  return merge.status === 'failed' ? `Merge failed: ${merge.error ?? 'no reason given'}` : 'Merge cancelled'
}

function MergeLine({ merge }: { merge: Merge }) {
  const tone = MERGE_TONES[merge.status]
  const at = merge.endedAt ?? merge.startedAt
  return (
    <Text as="span" size="xs" tone={tone} className="flex min-w-0 items-baseline gap-1 pl-6">
      <span className="truncate">{mergeText(merge)}</span>
      {merge.status === 'completed' && merge.revision && (
        <>
          <span aria-hidden="true">·</span>
          <Text size="xs" mono>
            {merge.revision.slice(0, 7)}
          </Text>
        </>
      )}
      <span aria-hidden="true">·</span>
      <time dateTime={at} className="whitespace-nowrap">
        {clockTime(at)}
      </time>
    </Text>
  )
}

export function WorkerCard({ entry, onOpen }: { entry: TimelineEntry; onOpen: () => void }) {
  const { worker, at } = entry
  const activity = useActivity(worker)
  const tone = rowTone(worker.status) ?? 'default'
  return (
    <Button
      variant="row"
      size="row"
      tone={tone}
      className={cn(
        'shrink-0 flex-col items-stretch gap-1 rounded-xl py-2.5',
        tone === 'default' && 'bg-card inset-ring inset-ring-border',
      )}
      title={`${worker.title} · ${STATUS_LABELS[worker.status]}`}
      onClick={onOpen}
    >
      <span className="flex min-w-0 items-start gap-2">
        <span className="mt-0.5">
          <WorkerIcon engine={worker.engine} running={worker.status === 'in_progress'} />
        </span>
        <Text as="span" tone="default" weight="medium" className="line-clamp-2 min-w-0 flex-1 text-pretty">
          {worker.title}
        </Text>
        <ChevronRight className="mt-1 size-3.5 shrink-0 text-faint" aria-hidden="true" />
      </span>
      <span className={cn(meta, 'pl-6')}>
        <StatusText worker={worker} />
        <span aria-hidden="true">·</span>
        <WorkerWhen worker={worker} at={at} />
      </span>
      <span className={cn(meta, 'pl-6')}>
        <ModelLabel choice={worker} />
      </span>
      <ActivityLines worker={worker} activity={activity} className="pl-6" />
    </Button>
  )
}

export function TimelineRow({ entry, onOpen }: { entry: TimelineEntry; onOpen: () => void }) {
  const { worker, merges, at } = entry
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
        <StatusText worker={worker} />
        <ChevronRight className="size-3.5 shrink-0 text-faint" aria-hidden="true" />
      </span>
      <span className={cn(meta, 'pl-6')}>
        <ModelLabel choice={worker} />
        <span aria-hidden="true">·</span>
        <WorkerWhen worker={worker} at={at} />
      </span>
      {merges.map(merge => (
        <MergeLine key={merge.id} merge={merge} />
      ))}
    </Button>
  )
}
