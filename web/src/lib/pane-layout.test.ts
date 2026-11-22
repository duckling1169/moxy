import { describe, expect, it } from 'vitest'

import { clampPaneSize, DETAILS_BOUNDS, learnSplitMax, MIN_CENTER_WIDTH, resolveSidebarWidths, TASK_LIST_BOUNDS } from './pane-layout'

describe('pane layout clamping', () => {
  it('clamps pane sizes within [min, max] and honors min when max is smaller', () => {
    expect(clampPaneSize(150, { min: 200, max: 420 })).toBe(200)
    expect(clampPaneSize(500, { min: 200, max: 420 })).toBe(420)
    expect(clampPaneSize(250, { min: 200, max: 180 })).toBe(200)
  })

  it('keeps both sidebars and center pane above minimums on half-screen desktop windows', () => {
    const resolved = resolveSidebarWidths({
      containerWidth: 900,
      taskList: { open: true, desired: 264, ...TASK_LIST_BOUNDS },
      details: { open: true, desired: 400, ...DETAILS_BOUNDS },
    })
    expect(resolved.bothFit).toBe(true)
    expect(resolved.taskListWidth).toBeGreaterThanOrEqual(TASK_LIST_BOUNDS.min)
    expect(resolved.detailsWidth).toBeGreaterThanOrEqual(DETAILS_BOUNDS.min)
    expect(900 - resolved.taskListWidth - resolved.detailsWidth).toBeGreaterThanOrEqual(MIN_CENTER_WIDTH)
    expect(resolved.detailsMax).toBe(900 - MIN_CENTER_WIDTH - resolved.taskListWidth)
    expect(resolved.taskListMax).toBe(900 - MIN_CENTER_WIDTH - resolved.detailsWidth)
  })

  it('prevents dead drag zones by capping max width to remaining space', () => {
    const resolved = resolveSidebarWidths({
      containerWidth: 1000,
      taskList: { open: true, desired: 264, ...TASK_LIST_BOUNDS },
      details: { open: true, desired: 640, ...DETAILS_BOUNDS },
    })
    expect(resolved.detailsWidth).toBe(416)
    expect(resolved.detailsMax).toBe(416)
    expect(1000 - resolved.taskListWidth - resolved.detailsWidth).toBe(MIN_CENTER_WIDTH)
  })

  it('reports bothFit false when container cannot hold both minimums plus center pane', () => {
    const resolved = resolveSidebarWidths({
      containerWidth: 800,
      taskList: { open: true, desired: 264, ...TASK_LIST_BOUNDS },
      details: { open: true, desired: 400, ...DETAILS_BOUNDS },
    })
    expect(resolved.bothFit).toBe(false)
    expect(resolved.detailsMax).toBe(480)
  })

  it('caps the Learn split dynamically to keep chat usable without dead drag zones or keyboard collapse', () => {
    expect(learnSplitMax(800)).toBe(75)
    expect(learnSplitMax(700)).toBe(71)
    expect(learnSplitMax(320)).toBe(37)
    expect(learnSplitMax(220)).toBe(20)
    expect(learnSplitMax(1800)).toBe(85)
    expect(learnSplitMax(0)).toBe(85)
  })
})
