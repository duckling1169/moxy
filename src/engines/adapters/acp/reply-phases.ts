import { airMeta } from './air-meta.js'

export type MessagePhase = 'commentary' | 'final_answer'

export type ReplyMessage = { id: string | null; phase: MessagePhase | null; text: string }

export function messagePhase(meta: unknown): MessagePhase | null {
  const phase = airMeta(meta)?.['phase']
  return phase === 'commentary' || phase === 'final_answer' ? phase : null
}

type Chunk = { id: string | null; phase: MessagePhase | null; text: string }

function continued(messages: readonly ReplyMessage[], chunk: Chunk): ReplyMessage | undefined {
  if (chunk.id !== null) return messages.find(message => message.id === chunk.id)
  const last = messages.at(-1)
  return last?.id === null && (!last.phase || !chunk.phase || last.phase === chunk.phase) ? last : undefined
}

export function addReplyText(messages: ReplyMessage[], chunk: Chunk): boolean {
  const found = continued(messages, chunk)
  if (!found) {
    messages.push({ ...chunk })
    return true
  }
  found.text += chunk.text
  found.phase ??= chunk.phase
  return false
}

export function splitReply(messages: readonly ReplyMessage[], whole: string): { output: string; progress: string[] } {
  const hasFinal = messages.some(message => message.phase === 'final_answer' && message.text.trim() !== '')
  const hasCommentary = messages.some(message => message.phase === 'commentary')
  if (!hasFinal || !hasCommentary) return { output: whole, progress: [] }
  const text = (message: ReplyMessage) => message.text.trim()
  return {
    progress: messages
      .filter(message => message.phase === 'commentary')
      .map(text)
      .filter(Boolean),
    output: messages
      .filter(message => message.phase !== 'commentary')
      .map(text)
      .filter(Boolean)
      .join('\n\n'),
  }
}
