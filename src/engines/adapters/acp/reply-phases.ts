import { airMeta } from './air-meta.js'

export type MessagePhase = 'commentary' | 'final_answer'

export type ReplyMessage = { id: string | null; phase: MessagePhase | null; text: string }

export function messagePhase(meta: unknown): MessagePhase | null {
  const phase = airMeta(meta)?.['phase']
  return phase === 'commentary' || phase === 'final_answer' ? phase : null
}

type Chunk = { id: string | null; phase: MessagePhase | null; text: string }

function continued(messages: readonly ReplyMessage[], chunk: Chunk, split: boolean): ReplyMessage | undefined {
  if (chunk.id !== null) return messages.find(message => message.id === chunk.id)
  const last = messages.at(-1)
  return !split && last?.id === null ? last : undefined
}

export function addReplyText(messages: ReplyMessage[], chunk: Chunk, split: boolean): boolean {
  const found = continued(messages, chunk, split)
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
