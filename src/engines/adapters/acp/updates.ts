import type { SessionUpdate as AcpSessionUpdate } from '@agentclientprotocol/sdk'

import type { WorkerStep } from '../../../contracts/api.js'
import { now } from '../../../shared/clock.js'
import type { ContextUsage, SessionUpdate } from '../adapter.js'
import { addReplyText, messagePhase } from './reply-phases.js'
import type { ReplyMessage } from './reply-phases.js'

const MAX_STEP_LENGTH = 140

export type ActivePrompt = {
  output: string
  messages: ReplyMessage[]
  context?: ContextUsage
  startsNewParagraph: boolean
  onUpdate?: (update: SessionUpdate) => void
}

export function handleSessionUpdate(update: AcpSessionUpdate, active: ActivePrompt, onStep: (step: WorkerStep) => void): void {
  if (
    (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') &&
    typeof update.title === 'string' &&
    update.title.trim()
  ) {
    const step: WorkerStep = { text: clip(update.title), at: now() }
    onStep(step)
    active.onUpdate?.({ kind: 'step', step })
  }
  if (update.sessionUpdate === 'usage_update') {
    if (Number.isFinite(update.used) && update.used >= 0 && Number.isFinite(update.size) && update.size > 0) {
      active.context = { used: update.used, limit: update.size }
      active.onUpdate?.({ kind: 'usage', usage: active.context })
    }
    return
  }
  if (update.sessionUpdate !== 'agent_message_chunk') {
    active.startsNewParagraph = active.output.length > 0
    return
  }
  if (update.content.type !== 'text') return
  const started = addReplyText(
    active.messages,
    { id: update.messageId ?? null, phase: messagePhase(update._meta), text: update.content.text },
    active.startsNewParagraph,
  )
  const chunk = ((started || active.startsNewParagraph) && active.output.length > 0 ? '\n\n' : '') + update.content.text
  active.output += chunk
  active.startsNewParagraph = false
  active.onUpdate?.({ kind: 'text', text: chunk })
}

function clip(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > MAX_STEP_LENGTH ? `${line.slice(0, MAX_STEP_LENGTH - 1)}…` : line
}
