import type { ClosedTaskStatus, ConversationPage, Snapshot, StateDelta, TaskPage, WorkerPage } from '../../../src/contracts/api'
import { applyStateDelta, mergeConversation, mergeTasks, mergeWorkers } from '../../../src/contracts/state-delta'
import { api, RequestError } from './api'
import { closedView, freshClosed } from './closed-tasks'
import type { ClosedPaging } from './closed-tasks'
import { reloadChangedBuild } from './web-build'

export type Connection = 'connecting' | 'live' | 'reconnecting' | 'offline'

export type LiveState = {
  snapshot: Snapshot | null
  connection: Connection
  denial: string | null
  reconnect: () => void
  conversation: { hasOlder: boolean; loading: boolean; loadOlder: () => void }
  closedTasks: Record<ClosedTaskStatus, { loaded: boolean; hasMore: boolean; loading: boolean; load: () => void }>
  standaloneWorkers: { hasMore: boolean; loading: boolean; loadMore: () => void }
}

export type LiveTransport = {
  state: (signal?: AbortSignal) => Promise<Snapshot>
  conversation: (options?: { limit?: number; before?: string }, signal?: AbortSignal) => Promise<ConversationPage>
  closedTasks: (status: ClosedTaskStatus, options?: { limit?: number; before?: string }, signal?: AbortSignal) => Promise<TaskPage>
  standaloneWorkers: (options?: { limit?: number; before?: string }, signal?: AbortSignal) => Promise<WorkerPage>
}

export type EventStreamLike = {
  readonly readyState: number
  addEventListener: (type: string, listener: (event: MessageEvent<string>) => void) => void
  close: () => void
}

const OFFLINE_AFTER_MS = 15_000
const ACCESS_CHECK_MS = 5_000
const RETRY_AFTER_MS = 2_000
const EVENT_STREAM_CLOSED = 2

function oldestStandaloneCursor(snapshot: Snapshot | null): string | undefined {
  if (!snapshot) return undefined
  const standalone = snapshot.workers.filter(worker => worker.taskId === null)
  const oldest = standalone.at(-1)
  return oldest ? `${oldest.createdAt}|${oldest.id}` : undefined
}

export class LiveStateStore {
  private snapshot: Snapshot | null = null
  private connection: Connection = 'connecting'
  private denial: string | null = null
  private loadingOlder = false
  private closed = freshClosed()
  private standalone = { cursor: null as string | null, exhausted: false, loading: false }
  private events: EventStreamLike | null = null
  private offlineTimer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private probe: AbortController | null = null
  private resyncing: AbortController | null = null
  private readonly pendingDeltas: string[] = []
  private buildCheck: AbortController | null = null
  private readonly listeners = new Set<() => void>()
  private cached: LiveState

  constructor(
    private readonly transport: LiveTransport = api,
    private readonly openEvents: (url: string) => EventStreamLike = url => new EventSource(url),
  ) {
    this.cached = this.buildState()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getState = (): LiveState => this.cached

  connect(): void {
    this.closeStream()
    const events = this.openEvents('/api/events')
    this.events = events
    events.addEventListener('open', () => {
      if (this.events !== events || (!this.snapshot && this.connection === 'connecting')) return
      this.probe?.abort()
      this.buildCheck?.abort()
      this.buildCheck = new AbortController()
      void reloadChangedBuild(this.buildCheck.signal).catch(() => {})
      this.resync()
    })
    this.offlineTimer ??= setTimeout(() => this.setConnection('offline'), OFFLINE_AFTER_MS)
    events.addEventListener('state', event => this.onState(event.data))
    events.addEventListener('delta', event => this.onDelta(event.data))
    events.addEventListener('error', () => this.onError(events))
  }

  disconnect(): void {
    this.clearOffline()
    this.closeStream()
  }

  resume = (): void => {
    if (this.events && !this.denial) this.connect()
  }

  private closeStream(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.buildCheck?.abort()
    this.probe?.abort()
    this.probe = null
    this.resyncing?.abort()
    this.resyncing = null
    this.events?.close()
    this.events = null
  }

  reconnect = (): void => {
    this.denial = null
    this.connection = 'connecting'
    this.clearOffline()
    this.emit()
    this.connect()
  }

  loadOlderConversation = (): void => {
    const cursor = this.snapshot?.conversationCursor
    if (!this.snapshot || !cursor || this.loadingOlder) return
    this.loadingOlder = true
    this.emit()
    void this.transport
      .conversation({ before: cursor })
      .then(page => {
        if (!this.snapshot || this.snapshot.conversationCursor !== cursor) return
        this.snapshot = {
          ...this.snapshot,
          conversation: mergeConversation(this.snapshot.conversation, page.entries),
          conversationCursor: page.cursor,
        }
      })
      .catch(() => {})
      .finally(() => {
        this.loadingOlder = false
        this.emit()
      })
  }

  loadClosedTasks = (status: ClosedTaskStatus): void => {
    const paging = this.closed[status]
    if (paging.loading || (paging.loaded && !paging.cursor)) return
    this.setClosed(status, { ...paging, loading: true })
    this.emit()
    const before = paging.loaded ? (paging.cursor ?? undefined) : undefined
    void this.transport
      .closedTasks(status, before ? { before } : {})
      .then(page => {
        if (this.snapshot) {
          this.snapshot = {
            ...this.snapshot,
            tasks: mergeTasks(this.snapshot.tasks, page.tasks),
            workers: mergeWorkers(this.snapshot.workers, page.workers),
          }
        }
        this.setClosed(status, { loaded: true, cursor: page.cursor, loading: false })
      })
      .catch(() => {
        this.setClosed(status, { ...this.closed[status], loading: false })
      })
      .finally(() => this.emit())
  }

  private setClosed(status: ClosedTaskStatus, paging: ClosedPaging): void {
    this.closed = { ...this.closed, [status]: paging }
  }

  loadMoreStandaloneWorkers = (): void => {
    const before = this.standalone.cursor ?? oldestStandaloneCursor(this.snapshot)
    if (this.standalone.loading || this.standalone.exhausted || !before) return
    this.standalone = { ...this.standalone, loading: true }
    this.emit()
    void this.transport
      .standaloneWorkers({ before })
      .then(page => {
        if (this.snapshot) {
          this.snapshot = { ...this.snapshot, workers: mergeWorkers(this.snapshot.workers, page.workers) }
        }
        this.standalone = { cursor: page.cursor, exhausted: page.cursor === null, loading: false }
      })
      .catch(() => {
        this.standalone = { ...this.standalone, loading: false }
      })
      .finally(() => this.emit())
  }

  private onState(raw: string): void {
    this.pendingDeltas.length = 0
    this.clearOffline()
    this.probe?.abort()
    this.probe = null
    this.resyncing?.abort()
    this.resyncing = null
    this.connection = 'live'
    this.applyFreshSnapshot(JSON.parse(raw) as Snapshot)
  }

  private onDelta(raw: string): void {
    if (this.resyncing) {
      this.pendingDeltas.push(raw)
      return
    }
    this.clearOffline()
    this.probe?.abort()
    this.probe = null
    this.connection = 'live'
    if (!this.snapshot) {
      this.resync()
      return
    }
    const result = applyStateDelta(this.snapshot, JSON.parse(raw) as StateDelta)
    if (result.status === 'applied') {
      this.snapshot = result.snapshot
      this.emit()
    } else if (result.status === 'gap') {
      this.resync()
    }
  }

  private onError(events: EventStreamLike): void {
    if (this.events !== events) return
    this.resyncing?.abort()
    this.resyncing = null
    if (this.connection !== 'offline') this.connection = 'reconnecting'
    this.offlineTimer ??= setTimeout(() => this.setConnection('offline'), OFFLINE_AFTER_MS)
    this.emit()
    if (this.probe) return
    const controller = new AbortController()
    this.probe = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(ACCESS_CHECK_MS)])
    void this.transport
      .state(signal)
      .catch((error: unknown) => {
        if (signal.aborted || !(error instanceof RequestError) || (error.status !== 401 && error.status !== 403)) return
        this.clearOffline()
        events.close()
        this.denial = error.message
        this.emit()
      })
      .finally(() => {
        if (this.probe === controller) this.probe = null
        if (this.events === events && events.readyState === EVENT_STREAM_CLOSED && !this.denial) {
          this.retryTimer ??= setTimeout(() => this.connect(), RETRY_AFTER_MS)
        }
      })
  }

  private resync(): void {
    if (this.resyncing) return
    const controller = new AbortController()
    this.resyncing = controller
    this.pendingDeltas.length = 0
    void this.transport
      .state(controller.signal)
      .then(fresh => {
        if (controller.signal.aborted) return
        this.resyncing = null
        this.clearOffline()
        this.connection = 'live'
        this.applyFreshSnapshot(fresh)
        for (const raw of this.pendingDeltas.splice(0)) this.onDelta(raw)
      })
      .catch(() => {
        if (!controller.signal.aborted) this.connect()
      })
      .finally(() => {
        if (this.resyncing === controller) this.resyncing = null
      })
  }

  private applyFreshSnapshot(next: Snapshot): void {
    this.snapshot = next
    this.closed = freshClosed()
    this.standalone = { cursor: null, exhausted: false, loading: false }
    this.emit()
  }

  private setConnection(next: Connection): void {
    this.connection = next
    this.emit()
  }

  private clearOffline(): void {
    if (this.offlineTimer) clearTimeout(this.offlineTimer)
    this.offlineTimer = null
  }

  private emit(): void {
    this.cached = this.buildState()
    for (const listener of this.listeners) listener()
  }

  private buildState(): LiveState {
    const loadedStandalone = this.snapshot ? this.snapshot.workers.filter(worker => worker.taskId === null).length : 0
    return {
      snapshot: this.snapshot,
      connection: this.connection,
      denial: this.denial,
      reconnect: this.reconnect,
      conversation: {
        hasOlder: Boolean(this.snapshot?.conversationCursor),
        loading: this.loadingOlder,
        loadOlder: this.loadOlderConversation,
      },
      closedTasks: {
        completed: closedView(this.closed.completed, this.snapshot?.completedTaskCount ?? 0, () => this.loadClosedTasks('completed')),
        dropped: closedView(this.closed.dropped, this.snapshot?.droppedTaskCount ?? 0, () => this.loadClosedTasks('dropped')),
      },
      standaloneWorkers: {
        hasMore: !this.standalone.exhausted && this.snapshot !== null && loadedStandalone < this.snapshot.standaloneWorkerCount,
        loading: this.standalone.loading,
        loadMore: this.loadMoreStandaloneWorkers,
      },
    }
  }
}
