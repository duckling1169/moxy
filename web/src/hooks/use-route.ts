import { useCallback, useEffect, useRef, useState } from 'react'

import { formatRoute, parseRoute, sameRoute } from '@/lib/route'
import type { Route } from '@/lib/route'

export function useRoute(defaultKind: 'moxy' | 'learn', onHistoryChange?: (route: Route) => void) {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location, defaultKind))
  const listener = useRef(onHistoryChange)
  useEffect(() => {
    listener.current = onHistoryChange
  }, [onHistoryChange])

  useEffect(() => {
    const sync = () => {
      const next = parseRoute(window.location, defaultKind)
      setRoute(current => (sameRoute(current, next) ? current : next))
      listener.current?.(next)
    }
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [defaultKind])

  const navigate = useCallback((next: Route) => {
    const target = formatRoute(next)
    if (window.location.hash !== target) {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${target}`)
    }
    setRoute(current => (sameRoute(current, next) ? current : next))
  }, [])

  return [route, navigate] as const
}
