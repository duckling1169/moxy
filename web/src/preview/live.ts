import { useSyncExternalStore } from 'react'
import { readSnapshot, subscribe } from './api'
export type { Connection } from '../lib/live'

export function useLiveState() {
  return { snapshot: useSyncExternalStore(subscribe, readSnapshot), connection: 'live' as const, denial: null }
}
