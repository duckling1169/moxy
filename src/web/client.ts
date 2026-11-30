import { setTimeout as sleep } from 'node:timers/promises'

import type { Message, OrchestratorTurn, PostedMessage, Snapshot, Task, Worker } from '../contracts/api.js'

export class MoxyClient {
  constructor(
    readonly baseUrl: string,
    private readonly token: string,
  ) {}

  async running(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(3000) })
      return response.ok && ((await response.json()) as { app?: unknown }).app === 'moxy'
    } catch {
      return false
    }
  }

  async waitUntilRunning(limitMs: number, pollMs = 1000): Promise<boolean> {
    const until = Date.now() + limitMs
    while (Date.now() < until) {
      if (await this.running()) return true
      await sleep(pollMs)
    }
    return false
  }

  state(): Promise<Snapshot> {
    return this.request<Snapshot>('GET', '/api/state')
  }

  async repoRoots(): Promise<string[]> {
    const [tasks, workers] = await Promise.all([this.request<Task[]>('GET', '/api/tasks'), this.request<Worker[]>('GET', '/api/workers')])
    return [...tasks.map(task => task.repoRoot), ...workers.map(worker => worker.repo?.root)].filter(
      (root): root is string => typeof root === 'string',
    )
  }

  shutdown(): Promise<{ pid: number }> {
    return this.request<{ pid: number }>('POST', '/api/shutdown', {})
  }

  post(text: string, id?: string): Promise<PostedMessage> {
    return this.request<PostedMessage>('POST', '/api/messages', { text, ...(id ? { id } : {}) })
  }

  async conversation(): Promise<Message[]> {
    return (await this.state()).conversation
  }

  async reply(source: string, pollMs = 1000): Promise<OrchestratorTurn> {
    for (;;) {
      const entries = await this.conversation()
      const message = entries.find(entry => entry.role === 'user' && entry.source === source)
      const turnId = message?.role === 'user' ? message.orchestratorTurnId : null
      const answer = entries.find(entry => entry.role === 'orchestrator' && entry.turn.id === turnId)
      if (answer?.role === 'orchestrator' && answer.turn.status !== 'in_progress') return answer.turn
      await sleep(pollMs)
    }
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch {
      throw new Error(`Moxy is not running on this machine (nothing answers at ${this.baseUrl})`)
    }
    const parsed = (await response.json()) as T & { error?: string }
    if (!response.ok) throw new Error(`${method} ${path}: ${parsed.error ?? `HTTP ${response.status}`}`)
    return parsed
  }
}
