import { useCallback, useState } from 'react'

function toStorageKey(key: string): string {
  if (import.meta.env.MODE === 'sandbox' && key.startsWith('learn:')) return `moxy:preview:${key}`
  return `moxy:${key}`
}

function read(key: string): string | null {
  if (import.meta.env.MODE === 'sandbox' && !key.startsWith('moxy:preview:')) return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  if (import.meta.env.MODE === 'sandbox' && !key.startsWith('moxy:preview:')) return
  try {
    localStorage.setItem(key, value)
  } catch {
    return
  }
}

export function useStoredState<T>(key: string, parse: (stored: string | null) => T, format: (value: T) => string = String) {
  const storageKey = toStorageKey(key)
  const [value, setValue] = useState(() => parse(read(storageKey)))
  const set = useCallback(
    (next: T) => {
      setValue(next)
      write(storageKey, format(next))
    },
    [storageKey, format],
  )
  return [value, set] as const
}

export function useStoredFlag(key: string, initial: boolean, forceInitial?: boolean) {
  return useStoredState(key, stored => {
    if (forceInitial !== undefined) return forceInitial
    return stored === null ? initial : stored === 'true'
  })
}
