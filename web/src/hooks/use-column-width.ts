import { useStoredState } from '@/hooks/use-stored-state'
import { clampPaneSize } from '@/lib/pane-layout'

export type ColumnWidth = {
  width: number
  min: number
  max: number
  setWidth: (value: number) => void
}

export function useColumnWidth(
  key: string,
  { initial, min, max, availableMax }: { initial: number; min: number; max: number; availableMax?: number },
): ColumnWidth {
  const effectiveMax = availableMax === undefined ? max : Math.max(min, Math.min(max, Math.floor(availableMax)))
  const [storedWidth, setStoredWidth] = useStoredState(key.startsWith('preview:') ? key : `width:${key}`, stored =>
    Number(stored) ? clampPaneSize(Number(stored), { min, max }) : initial,
  )
  const width = clampPaneSize(storedWidth, { min, max: effectiveMax })
  return {
    width,
    min,
    max: effectiveMax,
    setWidth: (value: number) => setStoredWidth(clampPaneSize(value, { min, max: effectiveMax })),
  }
}
