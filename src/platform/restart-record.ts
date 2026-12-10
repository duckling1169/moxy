import { readFile, rm, writeFile } from 'node:fs/promises'

import type { ConversationStore } from '../orchestrator/store.js'
import { now } from '../shared/clock.js'

type RestartRecord = { requestedAt: string; note: string }

export type RestartRecordStore = {
  save: (note: string | undefined) => Promise<void>
  clear: () => Promise<void>
}

export function restartRecordStore(path: string): RestartRecordStore {
  return {
    save: note => writeFile(path, JSON.stringify({ requestedAt: now(), note: note ?? '' } satisfies RestartRecord)),
    clear: () => rm(path, { force: true }),
  }
}

async function readRecord(path: string): Promise<RestartRecord | null> {
  try {
    const value = JSON.parse(await readFile(path, 'utf8')) as Partial<RestartRecord>
    return typeof value.requestedAt === 'string' ? { requestedAt: value.requestedAt, note: value.note ?? '' } : null
  } catch {
    return null
  }
}

function restartMessage({ requestedAt, note }: RestartRecord): string {
  const base = `Moxy restarted at your request (requested ${requestedAt}).`
  return note ? `${base} Note: ${note}` : base
}

export async function openRestartRecord(path: string, conversation: Pick<ConversationStore, 'receive'>): Promise<RestartRecordStore> {
  const record = await readRecord(path)
  if (record) {
    conversation.receive({
      kind: 'follow_up',
      source: `restart:${record.requestedAt}`,
      body: { id: 'restart', prompt: restartMessage(record), dueAt: record.requestedAt },
    })
    await rm(path, { force: true })
  }
  return restartRecordStore(path)
}
