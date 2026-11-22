import { CircleAlert } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

import type { Message, ModelChoice, OrchestratorTurn, Recovery } from '@contracts/api'
import { LocalMessageAttachment, MessageAttachments } from '@/components/attachments'
import { engineName } from '@/components/engine-icon'
import { Markdown } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Elapsed } from '@/components/ui/elapsed'
import { Text } from '@/components/ui/text'
import { WorkerIcon } from '@/components/worker-icon'
import { api } from '@/lib/api'
import { reportingTo } from '@/lib/errors'
import { clockTime } from '@/lib/format'
import { readingColumn, working } from '@/lib/styles'
import { cn } from '@/lib/utils'

const MOXY_MESSAGE = 'group/turn flex min-w-0 flex-col gap-1'
const USER_BUBBLE = 'max-w-4/5 rounded-xl bg-accent px-3.5 py-2 whitespace-pre-wrap wrap-anywhere max-md:max-w-5/6'
const AFTER_USER = 'flex flex-wrap items-center justify-end gap-2 text-xs'

type UserEntry = Extract<Message, { role: 'user' }>
type Retry = (turnId: number, settings?: ModelChoice) => void

export function Conversation({
  entries,
  offline,
  onError,
  localFiles,
  children,
  emptyMessage = 'Hi! What would you like to do?',
}: {
  entries: Message[]
  offline: boolean
  onError: (message: string) => void
  localFiles?: Record<number, File[]>
  children?: ReactNode
  emptyMessage?: string | null
}) {
  const stream = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const measuredSize = useRef({ width: 0, height: 0 })
  const turns = new Map(entries.flatMap(entry => (entry.role === 'orchestrator' ? [[entry.turn.id, entry.turn] as const] : [])))
  const lastUserOfTurn = new Map<number, number>()
  for (const entry of entries)
    if (entry.role === 'user' && entry.orchestratorTurnId !== null) lastUserOfTurn.set(entry.orchestratorTurnId, entry.inboxId)
  const running = entries.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')

  useLayoutEffect(() => {
    if (pinned.current && stream.current) stream.current.scrollTop = stream.current.scrollHeight
  }, [entries])

  useLayoutEffect(() => {
    const element = stream.current
    if (!element) return
    let visible = false
    const observer = new ResizeObserver(() => {
      const nextVisible = element.clientHeight > 0 && element.clientWidth > 0
      measuredSize.current = { width: element.clientWidth, height: element.clientHeight }
      if (nextVisible && (!visible || pinned.current)) {
        pinned.current = true
        element.scrollTop = element.scrollHeight
      }
      visible = nextVisible
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const act = reportingTo(onError)

  return (
    <div
      ref={stream}
      className="flex-1 overflow-auto px-7 pt-7 pb-3 max-md:px-4 max-md:pt-5 max-md:pb-2"
      onScroll={event => {
        const element = event.currentTarget
        if (element.clientHeight !== measuredSize.current.height || element.clientWidth !== measuredSize.current.width) return
        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40
      }}
    >
      <div className={cn(readingColumn, 'flex flex-col gap-5.5')} aria-live="polite">
        {entries.length === 0 && emptyMessage && (
          <div className={MOXY_MESSAGE}>
            <Text as="p" tone="muted">
              {emptyMessage}
            </Text>
          </div>
        )}
        {entries.map(entry => {
          if (entry.role === 'orchestrator') {
            const turn = entry.turn
            const hasMark = turn.status === 'failed' && lastUserOfTurn.has(turn.id)
            if (turn.retried || hasMark) return null
            return (
              <MoxyTurn
                key={`moxy-${turn.id}`}
                turn={turn}
                offline={offline}
                onError={onError}
                onRetry={settings => void act(() => api.retry(turn.id, settings))}
              />
            )
          }
          const turn = entry.orchestratorTurnId === null ? null : turns.get(entry.orchestratorTurnId)
          const failed = turn?.status === 'failed' && !turn.retried && lastUserOfTurn.get(turn.id) === entry.inboxId ? turn : null
          return (
            <UserMessage
              key={`user-${entry.inboxId}`}
              entry={entry}
              localFiles={localFiles?.[entry.inboxId]}
              failed={failed}
              queued={entry.orchestratorTurnId === null && running}
              offline={offline}
              onRetry={(turnId, settings) => void act(() => api.retry(turnId, settings))}
              onSendNow={() => void act(() => api.sendNow())}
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
  localFiles,
}: {
  entry: UserEntry
  failed: OrchestratorTurn | null
  queued: boolean
  offline: boolean
  onRetry: Retry
  onSendNow: () => void
  localFiles?: File[]
}) {
  const hasAttachments = Boolean(entry.attachments?.length || localFiles?.length)
  return (
    <div className="group/user flex flex-col items-end gap-1" data-testid={failed ? 'failed-message' : undefined}>
      <div className={cn(USER_BUBBLE, failed && 'min-w-0 max-w-none max-md:max-w-none')} data-testid="user-message">
        {hasAttachments ? (
          <div className="flex flex-col gap-2">
            {entry.text && <div>{entry.text}</div>}
            {entry.attachments && entry.attachments.length > 0 && <MessageAttachments files={entry.attachments} />}
            {localFiles?.map((file, index) => (
              <LocalMessageAttachment key={index} file={file} />
            ))}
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
            className="text-destructive max-md:min-h-8"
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
          <Button
            variant="text"
            size="inline"
            title="Stop Moxy's current turn and start a new one with this message"
            disabled={offline}
            onClick={onSendNow}
          >
            Send now
          </Button>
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
          <Button variant="link" size="inline" disabled={offline} onClick={() => onRetry()}>
            Retry
          </Button>
        </Text>
        {turn.recovery && <TurnRecovery recovery={turn.recovery} offline={offline} onRetry={onRetry} />}
      </div>
    )
  if (!turn.output) return turn.status === 'cancelled' && turn.error === 'Stopped by the user' ? <Stopped /> : null
  return (
    <div className={MOXY_MESSAGE} data-testid="moxy-message">
      <Markdown text={turn.output} onError={onError} />
      {turn.status === 'cancelled' && turn.error === 'Stopped by the user' && <Stopped />}
      <Byline turn={turn} text={turn.output} onError={onError} />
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
        <Button variant="link" size="inline" disabled={offline} onClick={() => onRetry(suggested)}>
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
  const model = [turn.model ?? engineName(turn.engine), turn.effort].filter(Boolean).join(' ')
  return (
    <div className="flex min-h-6 items-center gap-1.5 text-xs text-faint opacity-0 transition-opacity group-focus-within/turn:opacity-100 group-hover/turn:opacity-100 max-md:opacity-100">
      <WorkerIcon engine={turn.engine} small />
      <span>
        {model} · {clockTime(turn.endedAt ?? turn.startedAt)}
      </span>
      <CopyButton text={text} label="Copy response" onError={onError} />
    </div>
  )
}
