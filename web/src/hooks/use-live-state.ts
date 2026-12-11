import { useEffect, useState, useSyncExternalStore } from 'react'

import { LiveStateStore } from '@/lib/live-state-store'
import type { Connection, LiveState } from '@/lib/live-state-store'

export type { Connection, LiveState }

export function useLiveState(): LiveState {
  const [store] = useState(() => new LiveStateStore())
  useEffect(() => {
    store.connect()
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') store.resume()
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) store.resume()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('online', store.resume)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('online', store.resume)
      store.disconnect()
    }
  }, [store])
  return useSyncExternalStore(store.subscribe, store.getState)
}
