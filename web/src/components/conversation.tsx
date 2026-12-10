import { cleanProgress } from '@contracts/progress'
import { CircleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

import type { Message, ModelChoice, OrchestratorTurn, Recovery } from '@contracts/api'
import { MessageAttachments } from '@/components/attachments'
import { groupReplies } from '@/lib/reply-groups'
import { EarlierUpdates } from '@/components/foldable-reply'
import { engineName } from '@/components/engine-icon'
import { ModelLabel } from '@/components/model-label'
import { splitDetails } from '@contracts/details'
import { Markdown } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Elapsed } from '@/components/ui/elapsed'
import { Text } from '@/components/ui/text'
import { WorkerIcon } from '@/components/worker-icon'
import { useConversationScroll } from '@/hooks/use-conversation-scroll'
import type { ConversationPaging } from '@/hooks/use-conversation-scroll'
import { api } from '@/lib/api'
import type { ChatTransport } from '@/lib/api'
import { reportingTo } from '@/lib/errors'
import { clockTime } from '@/lib/format'
import { readingColumn, working } from '@/lib/styles'
import { cn } from '@/lib/utils'

const MOXY_MESSAGE = 'group/turn flex min-w-0 flex-col gap-1'
const USER_BUBBLE = 'max-w-4/5 rounded-xl bg-accent px-3.5 py-2 whitespace-pre-wrap wrap-anywhere max-md:max-w-5/6'
const AFTER_USER = 'flex flex-wrap items-center justify-end gap-2 text-xs'
const ERROR_LINK = 'text-destructive hover:text-destructive disabled:hover:text-destructive'

type UserEntry = Extract<Message, { role: 'user' }>
type Retry = (turnId: number, settings?: ModelChoice) => void

export function Conversation({
  entries,
  offline,
  onError,
  transport = api,
  children,
  emptyMessage = 'Hi! What would you like to do?',
  paging,
  foldReplies = true,
}: {
  entries: Message[]
  offline: boolean
  onError: (message: string) => void
  transport?: Pick<ChatTransport, 'retry' | 'sendNow'>
  children?: ReactNode
  emptyMessage?: string | null
  paging?: ConversationPaging
  foldReplies?: boolean
}) {
  const { stream, onScroll } = useConversationScroll(entries, paging, offline)
  const turns = new Map(entries.flatMap(entry => (entry.role === 'orchestrator' ? [[entry.turn.id, entry.turn] as const] : [])))
  const lastUserOfTurn = new Map<number, number>()
  for (const entry of entries)
    if (entry.role === 'user' && entry.orchestratorTurnId !== null) lastUserOfTurn.set(entry.orchestratorTurnId, entry.inboxId)
  const running = entries.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')

  const act = reportingTo(onError)
  const sendNow = transport.sendNow

  const visible = entries.filter(
    entry => entry.role === 'user' || !(entry.turn.retried || (entry.turn.status === 'failed' && lastUserOfTurn.has(entry.turn.id))),
  )
  const rows = foldReplies ? groupReplies(visible) : visible
  const renderTurn = (turn: OrchestratorTurn) => (
    <MoxyTurn
      key={turn.id}
      turn={turn}
      offline={offline}
      onError={onError}
      onRetry={settings => void act(() => transport.retry(turn.id, settings))}
    />
  )

  return (
    <div
      ref={stream}
      className="min-h-0 flex-1 overflow-auto px-7 pt-5 pb-3 max-md:px-4 max-md:pt-4 max-md:pb-2"
      style={{ overflowAnchor: 'none' }}
      onScroll={onScroll}
    >
      <div className={cn(readingColumn, 'flex flex-col gap-5.5')} aria-live="polite">
        {paging?.hasOlder && (
          <div className="flex justify-center">
            <Button variant="ghost" size="sm" disabled={offline || paging.loading} onClick={paging.loadOlder}>
              {paging.loading ? 'Loading older messages…' : 'Load older messages'}
            </Button>
          </div>
        )}
        {entries.length === 0 && emptyMessage && (
          <div className={MOXY_MESSAGE}>
            <Text as="p" tone="muted">
              {emptyMessage}
            </Text>
          </div>
        )}
        {rows.map(entry => {
          if (entry.role === 'updates')
            return (
              <EarlierUpdates key={`updates-${entry.turns.at(-1)?.id}`} turns={entry.turns}>
                {entry.turns.map(renderTurn)}
              </EarlierUpdates>
            )
          if (entry.role === 'orchestrator') return renderTurn(entry.turn)
          const turn = entry.orchestratorTurnId === null ? null : turns.get(entry.orchestratorTurnId)
          const failed = turn?.status === 'failed' && !turn.retried && lastUserOfTurn.get(turn.id) === entry.inboxId ? turn : null
          return (
            <UserMessage
              key={`user-${entry.inboxId}`}
              entry={entry}
              failed={failed}
              queued={entry.orchestratorTurnId === null && running}
              offline={offline}
              onRetry={(turnId, settings) => void act(() => transport.retry(turnId, settings))}
              onSendNow={sendNow ? () => void act(sendNow) : undefined}
            />
          )
        })}
        {children}
      </div>
    </div>
  )
}

function UserMessage({
  entry,
  failed,
  queued,
  offline,
  onRetry,
  onSendNow,
}: {
  entry: UserEntry
  failed: OrchestratorTurn | null
  queued: boolean
  offline: boolean
  onRetry: Retry
  onSendNow?: () => void
}) {
  const hasAttachments = Boolean(entry.attachments?.length)
  return (
    <div className="group/user flex flex-col items-end gap-1" data-testid={failed ? 'failed-message' : undefined}>
      <div className={cn(USER_BUBBLE, failed && 'min-w-0 max-w-none max-md:max-w-none')} data-testid="user-message">
        {hasAttachments ? (
          <div className="flex flex-col gap-2">
            {entry.text && <div>{entry.text}</div>}
            {entry.attachments && entry.attachments.length > 0 && <MessageAttachments files={entry.attachments} />}
          </div>
        ) : (
          entry.text
        )}
      </div>
      {failed && (
        <div className={cn(AFTER_USER, 'text-destructive')}>
          <span className="inline-flex items-center gap-1">
            <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{failed.error ?? 'Moxy could not reply'}</span>
          </span>
          <Button
            variant="link"
            size="inline"
            className={cn(ERROR_LINK, 'max-md:min-h-8')}
            aria-label="Failed. Retry"
            disabled={offline}
            onClick={() => onRetry(failed.id)}
          >
            Retry
          </Button>
        </div>
      )}
      {failed?.recovery && (
        <div className={AFTER_USER}>
          <TurnRecovery recovery={failed.recovery} offline={offline} onRetry={settings => onRetry(failed.id, settings)} />
        </div>
      )}
      {queued && (
        <div className={AFTER_USER}>
          <Text size="2xs" tone="faint">
            Queued
          </Text>
          {onSendNow && (
            <Button variant="text" size="inline" title="Interrupt Moxy and send this message now" disabled={offline} onClick={onSendNow}>
              Send now
            </Button>
          )}
        </div>
      )}
      {!failed && !queued && (
        <Text
          as="time"
          size="2xs"
          tone="faint"
          dateTime={entry.at}
          className="opacity-0 transition-opacity group-focus-within/user:opacity-100 group-hover/user:opacity-100 max-md:opacity-100"
        >
          {clockTime(entry.at)}
        </Text>
      )}
    </div>
  )
}

function MoxyTurn({
  turn,
  offline,
  onError,
  onRetry,
}: {
  turn: OrchestratorTurn
  offline: boolean
  onError: (message: string) => void
  onRetry: (settings?: ModelChoice) => void
}) {
  if (turn.status === 'in_progress') return <Working turn={turn} />
  if (turn.status === 'failed')
    return (
      <div className={MOXY_MESSAGE} data-testid="moxy-message">
        <Text as="div" size="xs" tone="destructive">
          {turn.error ?? 'Moxy could not reply'}{' '}
          <Button variant="link" size="inline" className={ERROR_LINK} disabled={offline} onClick={() => onRetry()}>
            Retry
          </Button>
        </Text>
        {turn.recovery && <TurnRecovery recovery={turn.recovery} offline={offline} onRetry={onRetry} />}
      </div>
    )
  const { main, details, before, after } = splitDetails(cleanProgress(turn.output ?? ''))
  if (!turn.output && !turn.attachments?.length)
    return turn.status === 'cancelled' && turn.error === 'Stopped by the user' ? <Stopped /> : null
  const body = (
    <>
      {(before ?? main) && <Markdown text={before ?? main} onError={onError} />}
      {details && (
        <details>
          <summary className="w-fit cursor-pointer rounded-md py-1 text-xs text-muted-foreground">Details</summary>
          <Markdown text={details} onError={onError} />
        </details>
      )}
      {after && <Markdown text={after} onError={onError} />}
      {Boolean(turn.attachments?.length) && <MessageAttachments files={turn.attachments ?? []} />}
      {turn.status === 'cancelled' && turn.error === 'Stopped by the user' && <Stopped />}
      <Byline turn={turn} text={turn.output ?? ''} onError={onError} />
    </>
  )
  return (
    <div className={MOXY_MESSAGE} data-testid="moxy-message">
      {body}
    </div>
  )
}

function Stopped() {
  return (
    <Text as="div" size="xs" tone="faint" role="status">
      Stopped
    </Text>
  )
}

function TurnRecovery({ recovery, offline, onRetry }: { recovery: Recovery; offline: boolean; onRetry: (settings: ModelChoice) => void }) {
  const suggested = recovery.suggested
  return (
    <Text as="div" size="xs" tone="destructive">
      {engineName(recovery.engine)}: {recovery.reason}.{' '}
      {recovery.resetsAt ? (
        <>
          Resets <time dateTime={recovery.resetsAt}>{clockTime(recovery.resetsAt)}</time>.{' '}
        </>
      ) : (
        'Reset time unavailable. '
      )}
      {suggested && (
        <Button variant="link" size="inline" className={ERROR_LINK} disabled={offline} onClick={() => onRetry(suggested)}>
          Switch to {engineName(suggested.engine)} and retry
        </Button>
      )}
    </Text>
  )
}

function Working({ turn }: { turn: OrchestratorTurn }) {
  return (
    <div className={working} role="status">
      <WorkerIcon engine={turn.engine} running small />
      <span>
        Moxy is working · <Elapsed from={turn.startedAt} />
      </span>
    </div>
  )
}

function Byline({ turn, text, onError }: { turn: OrchestratorTurn; text: string; onError: (message: string) => void }) {
  return (
    <div className="flex min-h-6 items-center gap-1.5 text-xs text-faint opacity-0 transition-opacity group-focus-within/turn:opacity-100 group-hover/turn:opacity-100 max-md:opacity-100">
      <WorkerIcon engine={turn.engine} small />
      <ModelLabel choice={turn} at={turn.endedAt ?? turn.startedAt} />
      <CopyButton text={text} label="Copy response" onError={onError} />
    </div>
  )
}
