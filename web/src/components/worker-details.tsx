import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'

import type { Turn, TurnStatus, Worker } from '@contracts/api'
import { DETAILS_BODY, DetailsHead, DetailsPlaceholder } from '@/components/details'
import type { DetailsProps } from '@/components/details'
import { ModelLabel } from '@/components/model-label'
import { Button } from '@/components/ui/button'
import { Elapsed } from '@/components/ui/elapsed'
import { Tabs } from '@/components/ui/tabs'
import { Text } from '@/components/ui/text'
import type { TextProps } from '@/components/ui/text'
import { useActivity } from '@/components/worker-activity'
import { WorkerActions } from '@/components/worker-actions'
import { WorkerFiles } from '@/components/worker-files'
import { WorkerIcon } from '@/components/worker-icon'
import { WorkerTurns } from '@/components/worker-turns'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { engineError } from '@/lib/engine-error'
import { startTime } from '@/lib/format'
import { STATUS_LABELS } from '@/lib/status'
import { meta } from '@/lib/styles'
import { cn } from '@/lib/utils'
import { workerOutcome } from '@/lib/worker-outcome'

type Tab = 'turns' | 'files'

const STATUS_TONES: Record<TurnStatus, TextProps['tone']> = {
  in_progress: 'default',
  completed: 'success',
  failed: 'destructive',
  cancelled: 'faint',
}

export function WorkerDetails({ id, ...props }: DetailsProps & { id: string }) {
  const { data, error, reload } = useFetched(signal => api.worker(id, signal), [id, props.revision])
  const [tab, setTab] = useState<Tab>('turns')
  if (!data || data.worker.id !== id) return <DetailsPlaceholder error={error} onRetry={reload} {...props} />
  const { worker, turns } = data
  return <WorkerDetailsBody worker={worker} turns={turns} tab={tab} onTabChange={setTab} {...props} />
}

function WorkerDetailsBody({
  worker,
  turns,
  tab,
  onTabChange,
  ...props
}: DetailsProps & { worker: Worker; turns: Turn[]; tab: Tab; onTabChange: (tab: Tab) => void }) {
  const activity = useActivity(worker)
  const { data: taskDetail } = useFetched(
    signal => (worker.taskId ? api.task(worker.taskId, signal) : Promise.resolve(null)),
    [worker.taskId, worker.status, props.revision],
  )
  const running = worker.status === 'in_progress'
  const lastTurn = turns.at(-1)
  const endedAt = running ? null : (lastTurn?.endedAt ?? lastTurn?.startedAt ?? worker.createdAt)
  const outcome = workerOutcome({
    worker,
    turnCount: turns.length,
    merges: taskDetail?.merges ?? [],
    step: activity?.step ?? null,
    failure: lastTurn?.error ? engineError(worker.engine, lastTurn.error) : null,
  })
  const changedCount = activity ? activity.changedFiles.length : null

  return (
    <>
      <DetailsHead title={worker.title} {...props}>
        {taskDetail && (
          <Button
            variant="link"
            size="inline"
            className="min-w-0 gap-0.5 self-start max-md:-my-2 max-md:min-h-11"
            aria-label={`Open task: ${taskDetail.task.title}`}
            onClick={() => props.onNavigate({ kind: 'task', id: taskDetail.task.id })}
          >
            <ChevronLeft className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{taskDetail.task.title}</span>
          </Button>
        )}
        <div className={cn(meta, 'flex-nowrap gap-1.5 [&>*]:shrink-0')}>
          <span className="inline-flex items-center gap-1.5">
            <WorkerIcon engine={worker.engine} running={running} small />
            <Text size="xs" tone={STATUS_TONES[worker.status]}>
              {STATUS_LABELS[worker.status]}
            </Text>
          </span>
          <Dot />
          <span className="min-w-0 shrink! truncate">
            <ModelLabel choice={worker} />
          </span>
          <Dot />
          <Elapsed from={worker.createdAt} to={endedAt} />
          <Dot />
          <time dateTime={worker.createdAt}>{startTime(worker.createdAt)}</time>
        </div>
        {outcome && (
          <Text as="div" size="xs" tone={worker.status === 'failed' ? 'destructive' : 'muted'} className="line-clamp-2" title={outcome}>
            {outcome}
          </Text>
        )}
      </DetailsHead>
      <Tabs
        label="Worker detail"
        value={tab}
        onChange={onTabChange}
        options={[
          {
            id: 'turns',
            name: `Turns (${turns.length})`,
            label: (
              <>
                Turns <span className="tabular-nums opacity-70">{turns.length}</span>
              </>
            ),
          },
          {
            id: 'files',
            name: changedCount === null ? 'Files changed' : `Files changed (${changedCount})`,
            label: <>Files changed{changedCount !== null && <span className="tabular-nums opacity-70"> {changedCount}</span>}</>,
          },
        ]}
      />
      <div className={DETAILS_BODY}>
        {tab === 'turns' ? (
          <WorkerTurns worker={worker} turns={turns} onError={props.onError} />
        ) : (
          <WorkerFiles worker={worker} offline={props.offline} />
        )}
      </div>
      <WorkerActions key={worker.id} worker={worker} lastTurn={lastTurn} offline={props.offline} onError={props.onError} />
    </>
  )
}

function Dot() {
  return <span aria-hidden="true">·</span>
}
