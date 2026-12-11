import { join } from 'node:path'

import { onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import type { OrchestratorTurnEnding } from './store.js'
import { ConversationStore, userMessage } from './store.js'

export async function open(name = 'moxy.db') {
  const home = await temporaryHome()
  const path = join(home, name)
  const database = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return { home, path, database, conversation: new ConversationStore(database) }
}

export function turn(conversation: ConversationStore, id: string, ending: Partial<OrchestratorTurnEnding> = {}) {
  conversation.receive(userMessage(id, id))
  const begun = conversation.beginTurn()
  if (!begun) throw new Error('Expected orchestrator turn')
  conversation.endTurn(begun.turn.id, { status: 'completed', output: 'Done', error: null, nativeSessionId: 'native', ...ending })
  return begun
}

export function begin(conversation: ConversationStore, id: string) {
  conversation.receive(userMessage(id, id))
  const begun = conversation.beginTurn()
  if (!begun) throw new Error('Expected orchestrator turn')
  return begun
}

export const measured = (first: number | null, last: number | null) => ({ measured: { first, last } })

export const occupied = (used: number, limit = 1_000_000) => ({ context: { used, limit } })

export function endMeasured(conversation: ConversationStore, ending: Partial<OrchestratorTurnEnding>) {
  conversation.endTurn(conversation.runningTurn()?.id ?? 0, {
    status: 'completed',
    output: 'Done',
    error: null,
    nativeSessionId: 'native',
    ...ending,
  })
}
