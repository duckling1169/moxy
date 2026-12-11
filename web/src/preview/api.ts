import type { MessageAttachment } from '@contracts/attachments'
import type { Message, Snapshot } from '@contracts/api'
import type { LearnChatState } from '@contracts/learn'
import type { ComposerMenu, Mention } from '@contracts/mentions'
import type { api as liveApi } from '../lib/api'

export { RequestError } from '../lib/api'
export type { ChatTransport } from '../lib/api'
import { initialSnapshot } from './data'
import { sampleHistory, sampleObjectives, sampleReply, topicRequest } from './learn'
import { sampleMerges, sampleSteps } from './tasks'
import { NOTES } from './task-text'
import { sampleTurns } from './worker-turns'

let snapshot: Snapshot = structuredClone(initialSnapshot)
const listeners = new Set<() => void>()
const files = new Map<string, { file: File; url: string }>()
const learnChats = new Map<string, Message[]>()

function previewMenu(): ComposerMenu {
  const tasks = snapshot.tasks.filter(task => task.status === 'in_progress' || task.status === 'on_hold')
  return {
    skills: [{ name: 'manage-notes', description: 'Save and tidy notes' }],
    mentions: [
      ...tasks.map((task): Mention => ({ kind: 'task', id: task.id, label: task.title })),
      ...['codex', 'claude', 'agy'].map((engine): Mention => ({ kind: 'engine', id: engine, label: engine })),
    ],
  }
}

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
function resolveAttachments(ids: readonly string[]): MessageAttachment[] {
  return ids.map(id => {
    const item = files.get(id)
    if (!item) throw new Error('Local attachment not found.')
    return { id, name: item.file.name, size: item.file.size, type: item.file.type, path: '' }
  })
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
  conversation: async () => ({ entries: [], cursor: null }),
  closedTasks: async () => ({ tasks: [], workers: [], cursor: null }),
  standaloneWorkers: async () => ({ workers: [], cursor: null }),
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
  menu: async () => previewMenu(),
  send: async ({ text, id, attachments, mentions = [] }) => {
    const known = previewMenu().mentions
    const at = new Date().toISOString()
    update({
      conversation: [
        ...snapshot.conversation,
        {
          role: 'user',
          inboxId: snapshot.revision + 1,
          source: id,
          text,
          attachments: resolveAttachments(attachments),
          mentions: mentions.flatMap(ref => known.filter(item => item.kind === ref.kind && item.id === ref.id)),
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
  learnChat: async (scope): Promise<LearnChatState> => {
    if (scope === 'home') {
      return { topic: null, objectives: [], entries: learnChats.get('home') ?? [], running: false, history: [] }
    }
    const topic = snapshot.learnTopics.find(item => item.id === scope)
    if (!topic) throw new Error('Sample topic not found.')
    return {
      topic,
      objectives: sampleObjectives(topic),
      entries: learnChats.get(scope) ?? sampleHistory(topic, snapshot.orchestrator),
      running: false,
      history: [],
    }
  },
  learnSend: async (scope, { text, id, attachments }) => {
    const topic = scope === 'home' ? undefined : snapshot.learnTopics.find(item => item.id === scope)
    if (scope !== 'home' && !topic) throw new Error('Sample topic not found.')
    const current = learnChats.get(scope) ?? sampleHistory(topic, snapshot.orchestrator)
    const turnId = current.length + 1
    const attached = resolveAttachments(attachments)
    const user: Message = {
      role: 'user',
      inboxId: turnId,
      source: id,
      text,
      ...(attached.length ? { attachments: attached } : {}),
      at: new Date().toISOString(),
      orchestratorTurnId: turnId,
    }
    if (scope === 'home') {
      const result = topicRequest(text, snapshot.learnTopics)
      const reply = sampleReply(result.reply, turnId, snapshot.orchestrator)
      learnChats.set('home', [...current, user, reply])
      update({ learnTopics: result.topics })
      return { source: id, received: true }
    }
    const replyText = `Let's explore ${topic?.title ?? scope}. What would you predict in a small example, and why?`
    const reply = sampleReply(replyText, turnId, snapshot.orchestrator)
    learnChats.set(scope, [...current, user, reply])
    update({
      learnTopics: snapshot.learnTopics.map(item => (item.id === scope ? { ...item, lastChatAt: user.at } : item)),
    })
    return { source: id, received: true }
  },
  learnStop: unavailable,
  learnRetry: unavailable,
  pushInfo: unavailable,
  pushSubscribe: unavailable,
  pushUnsubscribe: unavailable,
  pushTest: unavailable,
  task: async id => {
    const task = snapshot.tasks.find(item => item.id === id)
    if (!task) throw new Error('Sample task not found.')
    return {
      task,
      workers: snapshot.workers.filter(item => item.taskId === id),
      merges: sampleMerges.filter(item => item.taskId === id),
      noteRefs: id === 'sample-task' ? [sampleNote] : [],
      noteRefsNextOffset: null,
      projects: [],
      repoRoots: task.repoRoot ? [task.repoRoot] : [],
    }
  },
  taskNotes: async () => ({ items: [], nextOffset: null, omittedCount: 0 }),
  taskNote: async (_taskId, noteId, options) => {
    if (noteId !== sampleNote.id || (options?.revision !== undefined && options.revision !== sampleNote.revision))
      throw new Error('Sample note not found.')
    const offset = options?.offset ?? 0
    const body = NOTES.slice(offset, offset + 600)
    return {
      ...sampleNote,
      body,
      returnedCharacters: body.length,
      nextOffset: offset + body.length < NOTES.length ? offset + body.length : null,
    }
  },
  worker: async id => ({
    worker: worker(id),
    turns: sampleTurns[id] ?? [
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
        endedAt: worker(id).endedAt ?? null,
      },
    ],
  }),
  changes: async () => ({ diff: { files: [], patch: '', truncated: false }, fetchedAt: new Date().toISOString() }),
  activity: async id => ({
    step: worker(id).status === 'in_progress' ? { text: sampleSteps[id] ?? 'Sample step', at: new Date().toISOString() } : null,
    changedFiles: [],
    checkedAt: new Date().toISOString(),
  }),
  messageWorker: unavailable,
  stopWorker: unavailable,
} satisfies typeof liveApi

const sampleNote = {
  id: 1,
  title: 'Reordering decisions',
  revision: 1,
  createdAt: '2026-11-20T12:00:00.000Z',
  updatedAt: '2026-11-20T12:00:00.000Z',
  deletedAt: null,
  source: null,
  taskIds: ['sample-task'],
  projectIds: [],
  repos: [],
  bodyLength: NOTES.length,
  excerpt: NOTES.slice(0, 120),
  excerptCharacters: 120,
}
