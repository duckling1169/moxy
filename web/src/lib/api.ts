import type {
  ClosedTaskStatus,
  ConversationPage,
  EngineLimits,
  EngineModels,
  ModelChoice,
  MoxySettings,
  OrchestratorTurn,
  PostedMessage,
  Snapshot,
  TaskDetail,
  TaskPage,
  Worker,
  WorkerActivity,
  WorkerChanges,
  WorkerDetail,
  WorkerPage,
} from '@contracts/api'
import type { Engine } from '@contracts/engines'
import type { LearnChatState } from '@contracts/learn'
import type { ComposerMenu, MentionRef } from '@contracts/mentions'
import type { PushReport, PushStatus, PushSubscriptionJson } from '@contracts/push'
import type { NoteRead, NoteReference, RecallPage } from '@contracts/recall'

export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: 'no-store', ...init })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new RequestError(response.status, typeof body?.error === 'string' ? body.error : `Moxy returned HTTP ${response.status}`)
  }
  return response.json() as Promise<T>
}

function post<T>(path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

const workerPath = (id: string) => `/api/workers/${encodeURIComponent(id)}`
const learnChatPath = (scope: string) => `/api/learn/chats/${encodeURIComponent(scope)}`
export const uploadPath = (id: string) => `/api/uploads/${encodeURIComponent(id)}`

export type OutgoingMessage = { text: string; id: string; attachments: string[]; mentions?: MentionRef[] }

export type ChatTransport = {
  send: (message: OutgoingMessage) => Promise<PostedMessage>
  stop: () => Promise<{ stopped: boolean }>
  retry: (turnId: number, settings?: ModelChoice) => Promise<OrchestratorTurn>
  configure: (settings: ModelChoice) => Promise<ModelChoice>
  sendNow?: () => Promise<{ stopped: boolean }>
}

function pageUrl(base: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query.set(key, String(value))
  }
  const qs = query.toString()
  return qs ? `${base}?${qs}` : base
}

export const api = {
  state: (signal?: AbortSignal) => request<Snapshot>('/api/state', { signal }),
  conversation: (options: { limit?: number; before?: string } = {}, signal?: AbortSignal) =>
    request<ConversationPage>(pageUrl('/api/conversation', { limit: options.limit, before: options.before }), { signal }),
  closedTasks: (status: ClosedTaskStatus, options: { limit?: number; before?: string } = {}, signal?: AbortSignal) =>
    request<TaskPage>(pageUrl('/api/tasks', { status, limit: options.limit, before: options.before }), { signal }),
  standaloneWorkers: (options: { limit?: number; before?: string } = {}, signal?: AbortSignal) =>
    request<WorkerPage>(pageUrl('/api/workers', { standalone: 'true', limit: options.limit, before: options.before }), { signal }),
  pushInfo: (endpoint?: string) => request<PushStatus>(`/api/push${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''}`),
  pushSubscribe: (subscription: PushSubscriptionJson) => post<PushStatus>('/api/push/subscribe', { subscription }),
  pushUnsubscribe: (endpoint: string) => post<PushStatus>('/api/push/unsubscribe', { endpoint }),
  pushTest: () => post<PushReport>('/api/push/test'),
  models: (engine: Engine, signal?: AbortSignal) => request<EngineModels>(`/api/models/${engine}`, { signal }),
  refreshLimits: (engine: Engine) => post<EngineLimits[]>(`/api/limits/${engine}/refresh`),
  settings: (settings: MoxySettings) => post<MoxySettings>('/api/settings', settings),
  upload: (file: File) =>
    request<{ id: string }>('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
        'X-File-Type': file.type,
      },
      body: file,
    }),
  menu: (path: string, signal?: AbortSignal) => request<ComposerMenu>(pageUrl('/api/menu', { path: path || undefined }), { signal }),
  send: (message: OutgoingMessage) => post<PostedMessage>('/api/messages', message),
  stop: () => post<{ stopped: boolean }>('/api/orchestrator/stop'),
  sendNow: () => post<{ stopped: boolean }>('/api/orchestrator/send-now'),
  retry: (turnId: number, settings?: ModelChoice) => post<OrchestratorTurn>('/api/orchestrator/retry', { turnId, settings }),
  configure: (settings: ModelChoice) => post<ModelChoice>('/api/orchestrator/settings', settings),
  learnChat: (scope: string, signal?: AbortSignal) => request<LearnChatState>(learnChatPath(scope), { signal }),
  learnSend: (scope: string, body: { text: string; id: string; attachments: string[] }) =>
    post<PostedMessage>(`${learnChatPath(scope)}/messages`, body),
  learnStop: (scope: string) => post<{ stopped: boolean }>(`${learnChatPath(scope)}/stop`),
  learnRetry: (scope: string, body: { turnId: number; settings?: ModelChoice }) =>
    post<OrchestratorTurn>(`${learnChatPath(scope)}/retry`, body),
  task: (id: string, signal?: AbortSignal) => request<TaskDetail>(`/api/tasks/${encodeURIComponent(id)}`, { signal }),
  taskNotes: (taskId: string, offset: number) =>
    request<RecallPage<NoteReference>>(pageUrl(`/api/tasks/${encodeURIComponent(taskId)}/notes`, { offset })),
  taskNote: (taskId: string, noteId: number, options: { revision?: number; offset?: number; signal?: AbortSignal } = {}) =>
    request<NoteRead>(
      pageUrl(`/api/tasks/${encodeURIComponent(taskId)}/notes/${noteId}`, { revision: options.revision, offset: options.offset }),
      {
        signal: options.signal,
      },
    ),
  worker: (id: string, signal?: AbortSignal) => request<WorkerDetail>(workerPath(id), { signal }),
  changes: (id: string, signal?: AbortSignal) => request<WorkerChanges>(`${workerPath(id)}/changes`, { signal }),
  activity: (id: string, signal?: AbortSignal) => request<WorkerActivity>(`${workerPath(id)}/activity`, { signal }),
  messageWorker: (id: string, text: string) => post<Worker>(`${workerPath(id)}/message`, { text }),
  stopWorker: (id: string) => post<Worker>(`${workerPath(id)}/stop`),
}
