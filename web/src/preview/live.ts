import { useSyncExternalStore } from 'react'
import { readSnapshot, subscribe } from './api'
import type { LiveState } from '../hooks/use-live-state'
export type { Connection, LiveState } from '../hooks/use-live-state'

const noop = () => undefined

export function useLiveState(): LiveState {
  return {
    snapshot: useSyncExternalStore(subscribe, readSnapshot),
    connection: 'live',
    denial: null,
    reconnect: noop,
    conversation: { hasOlder: false, loading: false, loadOlder: noop },
    completedTasks: { loaded: true, hasMore: false, loading: false, load: noop },
    standaloneWorkers: { hasMore: false, loading: false, loadMore: noop },
  }
}
