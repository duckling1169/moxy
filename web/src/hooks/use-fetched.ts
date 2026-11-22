import { useCallback, useEffect, useState } from 'react'

import { errorMessage } from '@/lib/errors'

export type Fetched<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void }

export function useFetched<T>(load: (signal: AbortSignal) => Promise<T>, keys: unknown[], refreshMs: number | null = null): Fetched<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(true)
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => {
    setPending(true)
    setNonce(value => value + 1)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      value => {
        setData(value)
        setError(null)
        setPending(false)
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(errorMessage(failure))
          setPending(false)
        }
      },
    )
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Callers supply the request keys and may recreate the loader each render.
  }, [...keys, nonce])
  useEffect(() => {
    if (refreshMs === null) return
    const timer = setInterval(reload, refreshMs)
    return () => clearInterval(timer)
  }, [refreshMs, reload])
  return { data, error, loading: pending || (data === null && error === null), reload }
}
