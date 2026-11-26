import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import type { Turn, Worker, WorkerStep } from '@contracts/api'
import { DETAILS_BODY, DETAILS_SUBTITLE, DetailsHead, DetailsPlaceholder, useActivity } from '@/components/details'
import type { DetailsProps } from '@/components/details'
import { Markdown } from '@/components/markdown'
import { ModelLabel } from '@/components/model-label'
import { Button } from '@/components/ui/button'
import { ComposerBox, StopIcon } from '@/components/ui/composer-box'
import { CopyButton } from '@/components/ui/copy-button'
import { Elapsed } from '@/components/ui/elapsed'
import { SectionTitle } from '@/components/ui/section-title'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { WorkerChanges } from '@/components/worker-changes'
import { WorkerIcon } from '@/components/worker-icon'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { reportingTo } from '@/lib/errors'
import { clockTime, folderName } from '@/lib/format'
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

  return (
    <>
      <DetailsHead title={worker.title} {...props}>
        <div className={DETAILS_SUBTITLE}>
          <WorkerIcon engine={worker.engine} running={running} small />
          {!running && (
            <>
              <Text size="xs" tone={worker.status === 'failed' ? 'destructive' : 'muted'}>
                {STATUS_LABELS[worker.status]}
              </Text>
              <span aria-hidden="true">·</span>
            </>
          )}
          <ModelLabel choice={worker} at={worker.createdAt} />
          {running && (
            <span title={worker.createdAt}>
              · {worker.turnCount > 1 ? `Turn ${worker.turnCount} · ` : ''}
              Running <Elapsed from={worker.turnStartedAt} />
            </span>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          {worker.repo ? (
            <Text size="xs" tone="muted" mono className="min-w-0 flex-1 truncate" title={worker.repo.branch}>
              {worker.repo.branch}
            </Text>
          ) : (
            <Text size="xs" tone="muted" mono className="min-w-0 flex-1 truncate" title={worker.folder}>
              {folderName(worker.folder)}
            </Text>
          )}
          {worker.taskId && (
            <Button
              variant="link"
              size="inline"
              className="shrink-0 max-md:hidden"
              onClick={() => props.onNavigate({ kind: 'task', id: worker.taskId as string })}
            >
              Open task
            </Button>
          )}
        </div>
      </DetailsHead>
      {worker.repo && (
        <div className="border-b px-4 py-2">
          <Segmented
            label="Worker detail"
            options={['turns', 'changes'] as const}
            value={activeTab}
            onChange={onTabChange}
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
      <WorkerActions worker={worker} offline={props.offline} onError={props.onError} />
    </>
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
              className="gap-0.5 text-2xs"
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
      {turn.error && (
        <Text as="div" tone={turn.status === 'failed' ? 'destructive' : 'faint'} className="whitespace-pre-wrap">
          {turn.error}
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

const ACTIONS = 'border-t px-4 py-2.5'

function WorkerActions({ worker, offline, onError }: { worker: Worker; offline: boolean; onError: (message: string) => void }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const act = reportingTo(onError)
  if (worker.status === 'in_progress') {
    return (
      <div className={cn(ACTIONS, 'flex items-center justify-end')}>
        <Button
          variant="ghost"
          size="sm"
          className="bg-muted text-foreground hover:bg-border [&_svg]:size-3.5"
          disabled={offline}
          onClick={() => void act(() => api.stopWorker(worker.id))}
        >
          <StopIcon />
          Stop
        </Button>
      </div>
    )
  }
  const send = async () => {
    const message = text.trim()
    if (!message || offline || sending) return
    setSending(true)
    await act(async () => {
      await api.messageWorker(worker.id, message)
      setText('')
    })
    setSending(false)
  }
  return (
    <div className={ACTIONS}>
      <ComposerBox
        testId="worker-message-box"
        value={text}
        onChange={setText}
        onSend={() => void send()}
        canSend={text.trim() !== ''}
        sending={sending}
        disabled={offline}
        label="Message this worker"
        placeholder="Message this worker"
        sendLabel="Send"
        footer={
          <Text as="div" size="2xs" tone="faint" className="mt-1 px-1 text-right">
            <ModelLabel choice={worker} />
          </Text>
        }
      />
    </div>
  )
}
