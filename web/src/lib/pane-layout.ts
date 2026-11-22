export const MIN_CENTER_WIDTH = 320
const DESKTOP_BREAKPOINT = 768

export const TASK_LIST_BOUNDS = { initial: 264, min: 200, max: 420 } as const
export const DETAILS_BOUNDS = { initial: 400, min: 320, max: 640 } as const
export const LEARN_SPLIT_BOUNDS = { initial: 67, min: 20, max: 85 } as const
const MIN_LEARN_CHAT_HEIGHT = 200

export function learnSplitMax(containerHeight: number): number {
  if (containerHeight <= 0) return LEARN_SPLIT_BOUNDS.max
  const maxPercent = Math.floor(((containerHeight - MIN_LEARN_CHAT_HEIGHT) / containerHeight) * 100)
  return Math.max(LEARN_SPLIT_BOUNDS.min, Math.min(LEARN_SPLIT_BOUNDS.max, maxPercent))
}

export function clampPaneSize(value: number, { min, max }: { min: number; max: number }): number {
  const ceiling = Math.max(min, max)
  return Math.round(Math.min(ceiling, Math.max(min, value)))
}

type SidebarInput = { open: boolean; desired: number; min: number; max: number }

export type ResolvedSidebarLayout = {
  taskListWidth: number
  taskListMax: number
  detailsWidth: number
  detailsMax: number
  bothFit: boolean
}

export function resolveSidebarWidths({
  containerWidth,
  taskList,
  details,
}: {
  containerWidth: number
  taskList: SidebarInput
  details: SidebarInput
}): ResolvedSidebarLayout {
  const bothFit = containerWidth >= taskList.min + details.min + MIN_CENTER_WIDTH
  if (containerWidth < DESKTOP_BREAKPOINT) {
    return {
      taskListWidth: clampPaneSize(taskList.desired, taskList),
      taskListMax: taskList.max,
      detailsWidth: clampPaneSize(details.desired, details),
      detailsMax: details.max,
      bothFit: false,
    }
  }
  const budget = Math.max(0, containerWidth - MIN_CENTER_WIDTH)
  if (taskList.open && details.open && bothFit) {
    let taskWidth = clampPaneSize(taskList.desired, taskList)
    let detailWidth = clampPaneSize(details.desired, details)
    let overflow = taskWidth + detailWidth - budget
    if (overflow > 0) {
      const shrinkDetails = Math.min(overflow, detailWidth - details.min)
      detailWidth -= shrinkDetails
      overflow -= shrinkDetails
      const shrinkTask = Math.min(overflow, taskWidth - taskList.min)
      taskWidth -= shrinkTask
    }
    return {
      taskListWidth: taskWidth,
      taskListMax: Math.max(taskList.min, Math.min(taskList.max, budget - detailWidth)),
      detailsWidth: detailWidth,
      detailsMax: Math.max(details.min, Math.min(details.max, budget - taskWidth)),
      bothFit: true,
    }
  }
  const taskListMax = Math.max(taskList.min, Math.min(taskList.max, budget))
  const detailsMax = Math.max(details.min, Math.min(details.max, budget))
  return {
    taskListWidth: clampPaneSize(taskList.desired, { min: taskList.min, max: taskListMax }),
    taskListMax,
    detailsWidth: clampPaneSize(details.desired, { min: details.min, max: detailsMax }),
    detailsMax,
    bothFit,
  }
}
