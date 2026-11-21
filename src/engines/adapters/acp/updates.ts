import type { SessionUpdate as AcpSessionUpdate } from '@agentclientprotocol/sdk'

import type { WorkerStep } from '../../../contracts/api.js'
import { now } from '../../../shared/clock.js'
import type { ContextUsage, SessionUpdate } from '../adapter.js'

const MAX_STEP_LENGTH = 140

export type ActivePrompt = {
  output: string
  context?: ContextUsage
  toolSizes: Map<string, number>
  toolChars: number
  startsNewParagraph: boolean
  onUpdate?: (update: SessionUpdate) => void
}

export function handleSessionUpdate(update: AcpSessionUpdate, active: ActivePrompt, onStep: (step: WorkerStep) => void): void {
  if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
    const added = recordToolSize(update, active.toolSizes)
    if (added > 0) {
      active.toolChars += added
      active.onUpdate?.({ kind: 'tool_chars', chars: active.toolChars })
    }
    if (typeof update.title === 'string' && update.title.trim()) {
      const step: WorkerStep = { text: clip(update.title), at: now() }
      onStep(step)
      active.onUpdate?.({ kind: 'step', step })
    }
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
  const chunk = (active.startsNewParagraph ? '\n\n' : '') + update.content.text
  active.output += chunk
  active.startsNewParagraph = false
  active.onUpdate?.({ kind: 'text', text: chunk })
}

function recordToolSize(
  update: Extract<AcpSessionUpdate, { sessionUpdate: 'tool_call' | 'tool_call_update' }>,
  sizes: Map<string, number>,
): number {
  let added = 0
  for (const field of ['rawInput', 'rawOutput', 'content'] as const) {
    if (update[field] === undefined) continue
    const key = `${update.toolCallId}:${field}`
    const size = JSON.stringify(update[field]).length
    const previous = sizes.get(key) ?? 0
    added += Math.max(0, size - previous)
    sizes.set(key, Math.max(size, previous))
  }
  return added
}

function clip(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > MAX_STEP_LENGTH ? `${line.slice(0, MAX_STEP_LENGTH - 1)}…` : line
}
