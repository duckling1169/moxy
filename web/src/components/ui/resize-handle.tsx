import { useEffect, useRef, useState } from 'react'

import type { ColumnWidth } from '@/hooks/use-column-width'
import { cn } from '@/lib/utils'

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
        axis === 'vertical'
          ? 'inset-x-0 -bottom-2 h-4 cursor-row-resize max-md:-bottom-2.5 max-md:h-9'
          : 'inset-y-0 w-2 cursor-col-resize max-md:hidden',
        axis === 'horizontal' && (edge === 'right' ? '-right-1' : '-left-1'),
      )}
      onPointerDown={event => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const containerHeight = event.currentTarget.parentElement?.parentElement?.clientHeight || 1
        drag.current = {
          x: axis === 'vertical' ? event.clientY : event.clientX,
          width: column.width,
          unit: axis === 'vertical' ? 100 / containerHeight : 1,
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
        const horizontalStep = event.shiftKey ? 64 : 16
        const step = axis === 'vertical' ? 5 : horizontalStep
        if (event.key === (axis === 'vertical' ? 'ArrowUp' : 'ArrowLeft')) column.setWidth(column.width - step * direction)
        else if (event.key === (axis === 'vertical' ? 'ArrowDown' : 'ArrowRight')) column.setWidth(column.width + step * direction)
        else if (event.key === 'Enter' || event.key === ' ') onCollapse()
        else return
        event.preventDefault()
      }}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute bg-muted-foreground opacity-0 transition-opacity group-hover/handle:opacity-100 group-focus-visible/handle:bg-ring group-focus-visible/handle:opacity-100',
          axis === 'vertical' ? 'inset-x-0 bottom-2 h-0.5 translate-y-1/2 max-md:bottom-2.5' : 'inset-y-0 left-1/2 w-0.5 -translate-x-1/2',
          dragging && 'opacity-100',
        )}
      />
      {axis === 'vertical' && (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute bottom-2 left-1/2 h-1 w-9 -translate-x-1/2 translate-y-1/2 rounded-full bg-border transition-colors group-hover/handle:bg-muted-foreground group-focus-visible/handle:bg-ring max-md:bottom-2.5',
            dragging && 'bg-muted-foreground',
          )}
        />
      )}
    </div>
  )
}
