import { useState } from 'react'

import type { FileChange, Turn, Worker } from '@contracts/api'
import {
  ActivityLines,
  DETAILS_BODY,
  DETAILS_SUBTITLE,
  DetailsHead,
  DetailsPlaceholder,
  modelLine,
  useActivity,
  WorkerTiming,
} from '@/components/details'
import type { DetailsProps } from '@/components/details'
import { Markdown } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import { ComposerBox, StopIcon } from '@/components/ui/composer-box'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { WorkerIcon } from '@/components/worker-icon'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { patchLines } from '@/lib/diff'
import { reportingTo } from '@/lib/errors'
import { clockTime } from '@/lib/format'
import { STATUS_LABELS } from '@/lib/status'
import { meta, stack, working } from '@/lib/styles'
import { cn } from '@/lib/utils'

const CHANGES_REFRESH_MS = 15_000

const PATCH_TONE = { add: 'added', del: 'removed', hunk: 'faint', context: 'default' } as const

export function WorkerDetails({ id, ...props }: DetailsProps & { id: string }) {
  const { data, error, reload } = useFetched(signal => api.worker(id, signal), [id, props.revision])
  const [tab, setTab] = useState<'turns' | 'changes'>('turns')
  if (!data || data.worker.id !== id) return <DetailsPlaceholder error={error} onRetry={reload} {...props} />
  const { worker, turns } = data
  return (
    <>
      <DetailsHead title={worker.title} {...props}>
        <div className={DETAILS_SUBTITLE}>
          <WorkerIcon engine={worker.engine} running={worker.status === 'in_progress'} small />
          <span>{modelLine(worker)}</span>
        </div>
        <WorkerActivityLines worker={worker} />
        <div className={meta}>
          <Text size="xs" tone={worker.status === 'failed' ? 'destructive' : 'muted'}>
            {STATUS_LABELS[worker.status]}
          </Text>
          <WorkerTiming worker={worker} />
          {worker.repo && (
            <Text size="xs" tone="muted" mono>
              {worker.repo.branch}
            </Text>
          )}
          {worker.taskId && (
            <Button variant="link" size="inline" onClick={() => props.onNavigate({ kind: 'task', id: worker.taskId as string })}>
              Open task
            </Button>
          )}
        </div>
      </DetailsHead>
      <div className="flex gap-0.5 border-b px-2.5" role="tablist" aria-label="Worker detail">
        {(['turns', 'changes'] as const).map(name => (
          <Button
            key={name}
            variant="ghost"
            className={cn(
              'rounded-none border-b-2 border-transparent p-2 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground',
              tab === name && 'border-foreground text-foreground',
            )}
            role="tab"
            aria-selected={tab === name}
            onClick={() => setTab(name)}
          >
            {name === 'turns' ? 'Turns' : 'Changes'}
          </Button>
        ))}
      </div>
      <div className={DETAILS_BODY}>
        {tab === 'turns' ? (
          [...turns].reverse().map(turn => <TurnView key={turn.number} turn={turn} worker={worker} />)
        ) : (
          <Changes worker={worker} offline={props.offline} />
        )}
      </div>
      <WorkerActions worker={worker} offline={props.offline} onError={props.onError} />
    </>
  )
}

function WorkerActivityLines({ worker }: { worker: Worker }) {
  return <ActivityLines worker={worker} activity={useActivity(worker)} />
}

function TurnView({ turn, worker }: { turn: Turn; worker: Worker }) {
  return (
    <div className={stack}>
      <Text as="div" size="2xs" tone="faint">
        Turn {turn.number}
        {turn.model ? ` · ${turn.model}` : ''} · {clockTime(turn.startedAt)}
      </Text>
      <SectionTitle as="div" className="mb-1">
        Moxy asked
      </SectionTitle>
      <Text as="div" tone="muted" className="border-l-2 py-0.5 pl-2.5 whitespace-pre-wrap wrap-anywhere">
        {turn.input}
      </Text>
      <SectionTitle as="div" className="mb-1">
        Worker said
      </SectionTitle>
      {turn.output && <Markdown text={turn.output} />}
      {turn.status === 'in_progress' && (
        <div className={working}>
          <WorkerIcon engine={worker.engine} running small />
          <span>Still working</span>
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

function Changes({ worker, offline }: { worker: Worker; offline: boolean }) {
  const running = worker.status === 'in_progress'
  const { data, error, reload } = useFetched(
    signal => api.changes(worker.id, signal),
    [worker.id, worker.status],
    running ? CHANGES_REFRESH_MS : null,
  )
  if (!worker.repo)
    return (
      <Text as="div" tone="faint">
        This worker runs in a folder, not a worktree, so there is no diff.
      </Text>
    )
  const diff = data?.diff
  return (
    <>
      <div className={meta}>
        {data && <span>Fetched {clockTime(data.fetchedAt)}</span>}
        <Button variant="outline" size="sm" disabled={offline} onClick={reload}>
          Refresh
        </Button>
        {running && <span>Refreshes every 15 s while it runs</span>}
      </div>
      {error && (
        <Text as="div" tone="destructive" className="whitespace-pre-wrap">
          {error}
        </Text>
      )}
      {data && !diff && (
        <Text as="div" tone="faint">
          No worktree diff is available.
        </Text>
      )}
      {diff && (
        <>
          {diff.files.length ? (
            <div className="flex flex-col gap-0.75 font-mono text-xs">
              {diff.files.map(file => (
                <FileSummary key={file.path} file={file} />
              ))}
            </div>
          ) : (
            <Text as="div" tone="faint">
              No changes against where it started.
            </Text>
          )}
          {diff.patch && (
            <div className="overflow-auto rounded-md border bg-background px-2.5 py-2 font-mono text-2xs leading-relaxed whitespace-pre">
              {patchLines(diff.patch).map((line, index) => (
                <Text as="div" key={index} size="2xs" mono tone={PATCH_TONE[line.kind]}>
                  {line.text || ' '}
                </Text>
              ))}
            </div>
          )}
          {diff.truncated && (
            <Text as="div" tone="faint">
              The diff is too long to show in full.
            </Text>
          )}
        </>
      )}
    </>
  )
}

const FILE_STATUS: Record<FileChange['status'], string> = {
  added: 'new',
  modified: '',
  deleted: 'deleted',
  renamed: 'renamed',
  copied: 'copied',
  'type-changed': 'type changed',
  unmerged: 'unmerged',
  unknown: '',
}

function FileSummary({ file }: { file: FileChange }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <span className="min-w-0 flex-1 truncate" title={file.path}>
        {file.path}
      </span>
      {FILE_STATUS[file.status] && (
        <Text size="xs" tone="faint" mono>
          {FILE_STATUS[file.status]}
        </Text>
      )}
      {file.skipped && (
        <Text size="xs" tone="faint" mono>
          Skipped ({file.skipped})
        </Text>
      )}
      {file.binary && (
        <Text size="xs" tone="faint" mono>
          Binary
        </Text>
      )}
      {file.added !== null && (
        <Text size="xs" tone="added" mono>
          +{file.added}
        </Text>
      )}
      {file.removed !== null && (
        <Text size="xs" tone="removed" mono>
          −{file.removed}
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
          Stop worker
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
            {modelLine(worker)}
          </Text>
        }
      />
    </div>
  )
}
