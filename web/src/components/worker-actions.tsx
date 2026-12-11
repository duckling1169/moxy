import { useState } from 'react'
import { useComposerDraft } from '@/hooks/use-composer-draft'

import type { Turn, Worker } from '@contracts/api'
import { ModelLabel } from '@/components/model-label'
import { Button } from '@/components/ui/button'
import { ComposerBox, StopIcon } from '@/components/ui/composer-box'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/api'
import { errorMessage, reportingTo } from '@/lib/errors'
import { cn } from '@/lib/utils'

const ACTIONS = 'border-t px-4 py-2.5'

export function WorkerActions({
  worker,
  lastTurn,
  offline,
  onError,
}: {
  worker: Worker
  lastTurn: Turn | undefined
  offline: boolean
  onError: (message: string) => void
}) {
  const [text, setText] = useComposerDraft(`worker:${worker.id}`)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const act = reportingTo(onError)
  if (worker.status === 'in_progress') {
    return (
      <div className={cn(ACTIONS, 'flex items-center justify-end max-md:py-2')}>
        <Button
          variant="ghost"
          size="sm"
          className="bg-muted text-foreground hover:bg-border max-md:min-h-11 max-md:px-3.5 [&_svg]:size-3.5"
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
    setSendError(null)
    try {
      await api.messageWorker(worker.id, message)
      setText('')
    } catch (failure) {
      setSendError(errorMessage(failure))
    } finally {
      setSending(false)
    }
  }
  return (
    <div className={ACTIONS}>
      {sendError && (
        <div className="mb-2" role="alert">
          <EmptyState title="Couldn't confirm delivery" description={`${sendError} Check the worker's turns before sending again.`} />
        </div>
      )}
      {worker.status === 'failed' && lastTurn?.input && !text && (
        <EmptyState
          className="mb-2"
          description="Write a follow-up or reuse the last prompt to try again."
          action={
            <Button variant="link" size="inline" disabled={offline} onClick={() => setText(lastTurn.input)}>
              Reuse last prompt
            </Button>
          }
        />
      )}
      <ComposerBox
        testId="worker-message-box"
        value={text}
        onChange={text => {
          setText(text)
          setSendError(null)
        }}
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
