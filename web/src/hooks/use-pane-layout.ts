import { useEffect, useState } from 'react'

import type { ColumnWidth } from '@/hooks/use-column-width'
import { useStoredState } from '@/hooks/use-stored-state'
import { clampPaneSize, DETAILS_BOUNDS, resolveSidebarWidths, TASK_LIST_BOUNDS } from '@/lib/pane-layout'

export function usePaneLayout({ taskListOpen, detailsOpen }: { taskListOpen: boolean; detailsOpen: boolean }): {
  measureContainer: (element: HTMLDivElement | null) => void
  taskListWidth: ColumnWidth
  detailsWidth: ColumnWidth
  bothFit: boolean
} {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [containerWidth, setContainerWidth] = useState(() => (typeof window === 'undefined' ? 1280 : window.innerWidth))
  const [desiredTaskList, setDesiredTaskList] = useStoredState('width:task-list', stored =>
    Number(stored) ? clampPaneSize(Number(stored), TASK_LIST_BOUNDS) : TASK_LIST_BOUNDS.initial,
  )
  const [desiredDetails, setDesiredDetails] = useStoredState('width:details', stored =>
    Number(stored) ? clampPaneSize(Number(stored), DETAILS_BOUNDS) : DETAILS_BOUNDS.initial,
  )

  useEffect(() => {
    if (!container) return
    const update = () => {
      if (container.clientWidth > 0) setContainerWidth(container.clientWidth)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(container)
    return () => observer.disconnect()
  }, [container])

  const resolved = resolveSidebarWidths({
    containerWidth,
    taskList: { open: taskListOpen, desired: desiredTaskList, ...TASK_LIST_BOUNDS },
    details: { open: detailsOpen, desired: desiredDetails, ...DETAILS_BOUNDS },
  })

  return {
    measureContainer: setContainer,
    bothFit: resolved.bothFit,
    taskListWidth: {
      width: resolved.taskListWidth,
      min: TASK_LIST_BOUNDS.min,
      max: resolved.taskListMax,
      setWidth: value => setDesiredTaskList(clampPaneSize(value, { min: TASK_LIST_BOUNDS.min, max: resolved.taskListMax })),
    },
    detailsWidth: {
      width: resolved.detailsWidth,
      min: DETAILS_BOUNDS.min,
      max: resolved.detailsMax,
      setWidth: value => setDesiredDetails(clampPaneSize(value, { min: DETAILS_BOUNDS.min, max: resolved.detailsMax })),
    },
  }
}
