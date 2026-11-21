import { useEffect, useRef, useState } from 'react'

import { useStoredState } from '@/lib/stored'
import { cn } from '@/lib/utils'

export type ColumnWidth = ReturnType<typeof useColumnWidth>

export function useColumnWidth(key: string, initial: number, min: number, max: number) {
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)))
  const [width, setWidth] = useStoredState(key.startsWith('preview:') ? key : `width:${key}`, stored =>
    Number(stored) ? clamp(Number(stored)) : initial,
  )
  return { width, setWidth: (value: number) => setWidth(clamp(value)), min, max }
}

export function ResizeHandle({
  column,
  edge,
  label,
  onCollapse,
  axis = 'horizontal',
}: {
  column: ColumnWidth
  edge: 'left' | 'right'
  label: string
  onCollapse: () => void
  axis?: 'horizontal' | 'vertical'
}) {
  const drag = useRef<{ x: number; width: number; unit: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const direction = edge === 'right' ? 1 : -1
  useEffect(() => {
    if (!dragging) return
    document.body.style.cursor = axis === 'vertical' ? 'row-resize' : 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [dragging, axis])
  const end = () => {
    drag.current = null
    setDragging(false)
  }
  return (
    <div
      role="separator"
      aria-orientation={axis === 'vertical' ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={column.width}
      aria-valuemin={column.min}
      aria-valuemax={column.max}
      tabIndex={0}
      title="Drag to resize. Double-click to hide."
      className={cn(
        'group/handle absolute z-10 touch-none focus-visible:outline-none',
        axis === 'vertical' ? 'inset-x-0 -bottom-1 h-2 cursor-row-resize' : 'max-md:hidden inset-y-0 w-2 cursor-col-resize',
        axis === 'horizontal' && (edge === 'right' ? '-right-1' : '-left-1'),
      )}
      onPointerDown={event => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = {
          x: axis === 'vertical' ? event.clientY : event.clientX,
          width: column.width,
          unit: axis === 'vertical' ? 100 / event.currentTarget.parentElement!.parentElement!.clientHeight : 1,
        }
        setDragging(true)
      }}
      onPointerMove={event => {
        if (drag.current)
          column.setWidth(
            drag.current.width + ((axis === 'vertical' ? event.clientY : event.clientX) - drag.current.x) * direction * drag.current.unit,
          )
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onCollapse}
      onKeyDown={event => {
        const step = axis === 'vertical' ? 5 : event.shiftKey ? 64 : 16
        if (event.key === (axis === 'vertical' ? 'ArrowUp' : 'ArrowLeft')) column.setWidth(column.width - step * direction)
        else if (event.key === (axis === 'vertical' ? 'ArrowDown' : 'ArrowRight')) column.setWidth(column.width + step * direction)
        else return
        event.preventDefault()
      }}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute bg-ring opacity-0 transition-opacity group-hover/handle:opacity-100 group-focus-visible/handle:opacity-100',
          axis === 'vertical' ? 'inset-x-0 top-1/2 h-0.5 -translate-y-1/2' : 'inset-y-0 left-1/2 w-0.5 -translate-x-1/2',
          dragging && 'opacity-100',
        )}
      />
    </div>
  )
}
