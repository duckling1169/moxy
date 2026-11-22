import type { MessageAttachment } from '@contracts/attachments'
import type { Snapshot } from '@contracts/api'
import type { api as liveApi } from '../lib/api'

export { RequestError } from '../lib/api'
import { initialSnapshot } from './data'

let snapshot: Snapshot = structuredClone(initialSnapshot)
const listeners = new Set<() => void>()
const files = new Map<string, { file: File; url: string }>()
export const readSnapshot = () => snapshot
export const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function update(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next, revision: snapshot.revision + 1 }
  for (const listener of listeners) listener()
}
async function unavailable(): Promise<never> {
  throw new Error('This action is unavailable in Preview. No workers or builds run here.')
}
function worker(id: string) {
  const found = snapshot.workers.find(item => item.id === id)
  if (!found) throw new Error('Sample worker not found.')
  return found
}
export const uploadPath = (id: string) => {
  const item = files.get(id)
  if (!item) throw new Error('Local attachment not found. Preview resets on refresh.')
  return item.url
}
window.addEventListener('pagehide', (event: PageTransitionEvent) => {
  if (event.persisted) return
  for (const { url } of files.values()) URL.revokeObjectURL(url)
})

export const api = {
  state: async () => snapshot,
  models: async engine => ({
    engine,
    models: [{ id: 'preview', label: 'Sample model', efforts: ['low', 'medium', 'high'], isDefault: true }],
    error: null,
  }),
  refreshLimits: async () => snapshot.limits,
  settings: async settings => {
    update({ settings })
    return settings
  },
  configure: async orchestrator => {
    update({ orchestrator })
    return orchestrator
  },
  upload: async file => {
    const id = crypto.randomUUID()
    files.set(id, { file, url: URL.createObjectURL(file) })
    return { id }
  },
  send: async (text, id, attachments) => {
    const at = new Date().toISOString()
    const attached: MessageAttachment[] = attachments.map(id => {
      const { file } =
        files.get(id) ??
        (() => {
          throw new Error('Local attachment not found.')
        })()
      return { id, name: file.name, size: file.size, type: file.type, path: '' }
    })
    update({
      conversation: [
        ...snapshot.conversation,
        {
          role: 'user',
          inboxId: snapshot.revision + 1,
          source: id,
          text,
          attachments: attached,
          at,
          orchestratorTurnId: null,
        },
      ],
    })
    return { source: id, received: true }
  },
  stop: unavailable,
  sendNow: unavailable,
  retry: unavailable,
  pushInfo: unavailable,
  pushSubscribe: unavailable,
  pushUnsubscribe: unavailable,
  pushTest: unavailable,
  task: async id => {
    const task = snapshot.tasks.find(item => item.id === id)
    if (!task) throw new Error('Sample task not found.')
    return { task, workers: snapshot.workers.filter(item => item.taskId === id), merges: [] }
  },
  worker: async id => ({
    worker: worker(id),
    turns: [
      {
        number: 1,
        input: 'Illustrative worker; no worker is running.',
        sender: 'moxy',
        model: 'preview',
        effort: 'medium',
        status: worker(id).status,
        output: null,
        error: null,
        startedAt: worker(id).turnStartedAt,
        endedAt: null,
      },
    ],
  }),
  changes: async () => ({ diff: { files: [], patch: '', truncated: false }, fetchedAt: new Date().toISOString() }),
  activity: async () => ({
    step: { text: 'Sample activity; no worker or build is running.', at: new Date().toISOString() },
    changedFiles: [],
    checkedAt: new Date().toISOString(),
  }),
  messageWorker: unavailable,
  stopWorker: unavailable,
} satisfies typeof liveApi
