import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import type { Turn, Worker, WorkerStep } from '@contracts/api'
import { DETAILS_BODY, DETAILS_SUBTITLE, DetailsHead, DetailsPlaceholder } from '@/components/details'
import type { DetailsProps } from '@/components/details'
import { Markdown } from '@/components/markdown'
import { ModelLabel } from '@/components/model-label'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Elapsed } from '@/components/ui/elapsed'
import { SectionTitle } from '@/components/ui/section-title'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { useActivity } from '@/components/worker-activity'
import { WorkerActions } from '@/components/worker-actions'
import { WorkerChanges } from '@/components/worker-changes'
import { WorkerIcon } from '@/components/worker-icon'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { engineError } from '@/lib/engine-error'
import { branchParts, clockTime, folderName } from '@/lib/format'
import { STATUS_LABELS } from '@/lib/status'
import { stack, working } from '@/lib/styles'
import { cn } from '@/lib/utils'

const LONG_PROMPT_CHARS = 200
const LONG_PROMPT_LINES = 3

function isLongPrompt(text: string): boolean {
  return text.length > LONG_PROMPT_CHARS || text.split('\n').length > LONG_PROMPT_LINES
}

export function WorkerDetails({ id, ...props }: DetailsProps & { id: string }) {
  const { data, error, reload } = useFetched(signal => api.worker(id, signal), [id, props.revision])
  const [tab, setTab] = useState<'turns' | 'changes'>('turns')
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
}: DetailsProps & {
  worker: Worker
  turns: Turn[]
  tab: 'turns' | 'changes'
  onTabChange: (tab: 'turns' | 'changes') => void
}) {
  const activity = useActivity(worker)
  const activeTab = worker.repo ? tab : 'turns'
  const changedCount = activity ? activity.changedFiles.length : null
  const running = worker.status === 'in_progress'
  const lastTurn = turns.at(-1)
  const startedAt = lastTurn?.startedAt ?? worker.turnStartedAt
  const endedAt = running ? null : (lastTurn?.endedAt ?? startedAt)

  return (
    <>
      <DetailsHead title={worker.title} {...props}>
        <div className={DETAILS_SUBTITLE}>
          <span className="inline-flex items-center gap-1.5">
            <WorkerIcon engine={worker.engine} running={running} small />
            <Text size="xs" tone={worker.status === 'failed' ? 'destructive' : 'muted'}>
              {STATUS_LABELS[worker.status]}
            </Text>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true">·</span>
            <ModelLabel choice={worker} />
          </span>
          <span className="inline-flex items-center gap-1.5" title={worker.createdAt}>
            <span aria-hidden="true">·</span>
            <Elapsed from={startedAt} to={endedAt} />
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          {worker.repo ? (
            <BranchLabel branch={worker.repo.branch} />
          ) : (
            <Text size="xs" tone="muted" mono className="min-w-0 flex-1 truncate" title={worker.folder}>
              {folderName(worker.folder)}
            </Text>
          )}
          {worker.taskId && (
            <Button
              variant="link"
              size="inline"
              className="shrink-0 max-md:-my-1 max-md:py-1"
              onClick={() => props.onNavigate({ kind: 'task', id: worker.taskId as string })}
            >
              Open task
            </Button>
          )}
        </div>
      </DetailsHead>
      {worker.repo && (
        <div className="border-b px-4 py-2 max-md:py-1.5">
          <Segmented
            label="Worker detail"
            options={['turns', 'changes'] as const}
            value={activeTab}
            onChange={onTabChange}
            itemClassName="max-md:min-h-11 max-md:px-3"
            names={{
              turns: `Turns (${turns.length})`,
              changes: changedCount !== null ? `Changes (${changedCount})` : 'Changes',
            }}
            labels={{
              turns: (
                <>
                  Turns <span className="tabular-nums opacity-70">{turns.length}</span>
                </>
              ),
              changes: <>Changes{changedCount !== null && <span className="tabular-nums opacity-70"> {changedCount}</span>}</>,
            }}
          />
        </div>
      )}
      <div className={DETAILS_BODY}>
        {activeTab === 'turns' ? (
          <div className="flex flex-col divide-y">
            {[...turns].reverse().map(turn => (
              <TurnView
                key={turn.number}
                turn={turn}
                worker={worker}
                step={turn.status === 'in_progress' ? (activity?.step ?? null) : null}
                onError={props.onError}
              />
            ))}
          </div>
        ) : (
          <WorkerChanges worker={worker} offline={props.offline} />
        )}
      </div>
      <WorkerActions key={worker.id} worker={worker} lastTurn={lastTurn} offline={props.offline} onError={props.onError} />
    </>
  )
}

function BranchLabel({ branch }: { branch: string }) {
  const { head, tail } = branchParts(branch)
  return (
    <Text size="xs" tone="muted" mono className="flex min-w-0 flex-1" title={branch}>
      {head && <span className="min-w-0 truncate">{head}</span>}
      <span className="shrink-0">{tail}</span>
    </Text>
  )
}

function TurnView({
  turn,
  worker,
  step,
  onError,
}: {
  turn: Turn
  worker: Worker
  step: WorkerStep | null
  onError: (message: string) => void
}) {
  const long = isLongPrompt(turn.input)
  const [expanded, setExpanded] = useState(!long)
  const promptLabel = turn.sender === 'user' ? 'You' : 'Prompt'
  const showResponseHeading = Boolean(turn.output) || turn.status !== 'in_progress'

  return (
    <div className={cn(stack, 'py-4 first:pt-0 last:pb-0')} data-testid={`worker-turn-${turn.number}`}>
      <Text as="div" size="2xs" tone="faint" className="flex flex-wrap items-center gap-1.5 tabular-nums">
        <span>Turn {turn.number} ·</span>
        <WorkerIcon engine={worker.engine} small />
        <ModelLabel choice={{ engine: worker.engine, model: turn.model, effort: turn.effort }} at={turn.endedAt ?? turn.startedAt} />
        {turn.output && <CopyButton text={turn.output} label="Copy response" onError={onError} />}
      </Text>
      <div>
        <div className="mb-1 flex items-center gap-1.5">
          <SectionTitle as="div">{promptLabel}</SectionTitle>
          {long && (
            <Button
              variant="text"
              size="inline"
              className="relative gap-0.5 text-2xs max-md:-mt-0.5 max-md:-mb-2.5 max-md:min-h-11 max-md:px-1"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <ChevronRight className={cn('size-3 transition-transform', expanded && 'rotate-90')} aria-hidden="true" />
              {expanded ? 'Hide prompt' : 'Show full prompt'}
            </Button>
          )}
        </div>
        <Text
          as="div"
          tone="muted"
          className={cn('border-l-2 py-0.5 pl-2.5 whitespace-pre-wrap wrap-anywhere', !expanded && 'line-clamp-2')}
        >
          {turn.input}
        </Text>
      </div>
      {showResponseHeading && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <SectionTitle as="div">Response</SectionTitle>
        </div>
      )}
      {turn.output && <Markdown text={turn.output} onError={onError} />}
      {turn.status === 'in_progress' && (
        <div className={cn(stack, 'pt-1')}>
          <div className={working} role="status">
            <WorkerIcon engine={worker.engine} running small />
            <span>
              Working · <Elapsed from={turn.startedAt} />
            </span>
          </div>
          {step && (
            <Text as="div" size="xs" tone="muted" className="truncate" title={`${step.text} · ${clockTime(step.at)}`}>
              Now: <Text size="xs">{step.text}</Text>
            </Text>
          )}
        </div>
      )}
      {turn.diagnostics?.stopReason && (
        <Text as="div" size="xs" tone="muted">
          Stop reason: {turn.diagnostics.stopReason}
        </Text>
      )}
      {Boolean(turn.diagnostics?.warnings.length) && (
        <Text as="div" size="xs" tone="muted" className="whitespace-pre-wrap break-words">
          {turn.diagnostics?.warnings.join('\n')}
        </Text>
      )}
      {turn.error && (
        <Text as="div" tone={turn.status === 'failed' ? 'destructive' : 'faint'} className="whitespace-pre-wrap">
          {engineError(worker.engine, turn.error)}
        </Text>
      )}
      {!turn.output && !turn.error && turn.status !== 'in_progress' && (
        <Text as="div" tone="faint">
          {STATUS_LABELS[turn.status]}
        </Text>
      )}
    </div>
  )
}
