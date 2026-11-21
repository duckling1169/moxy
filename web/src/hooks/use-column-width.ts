import { useStoredState } from '@/hooks/use-stored-state'

export type ColumnWidth = ReturnType<typeof useColumnWidth>

export function useColumnWidth(key: string, { initial, min, max }: { initial: number; min: number; max: number }) {
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)))
  const [width, setWidth] = useStoredState(key.startsWith('preview:') ? key : `width:${key}`, stored =>
    Number(stored) ? clamp(Number(stored)) : initial,
  )
  return { width, setWidth: (value: number) => setWidth(clamp(value)), min, max }
}
