import type {
  EngineLimits,
  EngineModels,
  ModelChoice,
  MoxySettings,
  OrchestratorTurn,
  PostedMessage,
  Snapshot,
  TaskDetail,
  Worker,
  WorkerActivity,
  WorkerChanges,
  WorkerDetail,
} from '@contracts/api'
import type { Engine } from '@contracts/engines'
import type { LearnChatState } from '@contracts/learn'
import type { PushReport, PushStatus, PushSubscriptionJson } from '@contracts/push'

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

export type ChatTransport = {
  send: (text: string, id: string, attachments: string[]) => Promise<PostedMessage>
  stop: () => Promise<{ stopped: boolean }>
  retry: (turnId: number, settings?: ModelChoice) => Promise<OrchestratorTurn>
  configure: (settings: ModelChoice) => Promise<ModelChoice>
  sendNow?: () => Promise<{ stopped: boolean }>
}

export const api = {
  state: (signal?: AbortSignal) => request<Snapshot>('/api/state', { signal }),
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
  send: (text: string, id: string, attachments: string[]) => post<PostedMessage>('/api/messages', { text, id, attachments }),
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
  worker: (id: string, signal?: AbortSignal) => request<WorkerDetail>(workerPath(id), { signal }),
  changes: (id: string, signal?: AbortSignal) => request<WorkerChanges>(`${workerPath(id)}/changes`, { signal }),
  activity: (id: string, signal?: AbortSignal) => request<WorkerActivity>(`${workerPath(id)}/activity`, { signal }),
  messageWorker: (id: string, text: string) => post<Worker>(`${workerPath(id)}/message`, { text }),
  stopWorker: (id: string) => post<Worker>(`${workerPath(id)}/stop`),
}
