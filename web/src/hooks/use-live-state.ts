import { useEffect, useState, useSyncExternalStore } from 'react'

import { LiveStateStore } from '@/lib/live-state-store'
import type { Connection, LiveState } from '@/lib/live-state-store'

export type { Connection, LiveState }

export function useLiveState(): LiveState {
  const [store] = useState(() => new LiveStateStore())
  useEffect(() => {
    store.connect()
    return () => store.disconnect()
  }, [store])
  return useSyncExternalStore(store.subscribe, store.getState)
}
