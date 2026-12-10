import type { Message, OrchestratorTurn } from '@contracts/api'

type Updates = { role: 'updates'; turns: OrchestratorTurn[] }

export function groupReplies(entries: Message[]) {
  const rows: (Message | Updates)[] = []
  let updates: Updates | undefined
  for (const [index, entry] of entries.entries()) {
    const next = entries[index + 1]
    if (isReply(entry) && next && isReply(next)) {
      if (!updates) {
        updates = { role: 'updates', turns: [] }
        rows.push(updates)
      }
      updates.turns.push(entry.turn)
    } else {
      updates = undefined
      rows.push(entry)
    }
  }
  return rows
}

function isReply(entry: Message): entry is Extract<Message, { role: 'orchestrator' }> {
  return entry.role === 'orchestrator' && Boolean(entry.turn.output) && !['failed', 'in_progress'].includes(entry.turn.status)
}
