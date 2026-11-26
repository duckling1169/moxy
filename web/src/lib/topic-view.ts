import { estimatedLabelWidth, renderRadius } from './topic-layout'
import type { MapBounds, SettledTopic } from './topic-layout'

export type Rect = { left: number; right: number; top: number; bottom: number }

export type LabelPlacement = {
  dx: number
  dy: number
  anchor: 'start' | 'middle' | 'end'
  box: Rect
}

export const MAP_SAFE_INSETS = { top: 14, right: 18, bottom: 58, left: 18 } as const

export function zoomControlsBox(size: { width: number; height: number }, translate: { x: number; y: number }): Rect {
  return {
    left: size.width / 2 - 140 - translate.x,
    right: size.width / 2 - translate.x,
    top: size.height / 2 - 60 - translate.y,
    bottom: size.height / 2 - translate.y,
  }
}

export function mapViewportBox(size: { width: number; height: number }, translate: { x: number; y: number }): Rect {
  return {
    left: -size.width / 2 + 6 - translate.x,
    right: size.width / 2 - 6 - translate.x,
    top: -size.height / 2 + 6 - translate.y,
    bottom: size.height / 2 - 6 - translate.y,
  }
}

export function fitMapView(bounds: MapBounds, size: { width: number; height: number }): { fit: number; offsetX: number; offsetY: number } {
  const usableWidth = Math.max(40, size.width - MAP_SAFE_INSETS.left - MAP_SAFE_INSETS.right)
  const usableHeight = Math.max(40, size.height - MAP_SAFE_INSETS.top - MAP_SAFE_INSETS.bottom)
  const spanX = Math.max(60, bounds.maxX - bounds.minX)
  const spanY = Math.max(60, bounds.maxY - bounds.minY)
  const fit = Math.min(usableWidth / spanX, usableHeight / spanY)
  const worldCenterX = (bounds.minX + bounds.maxX) / 2
  const worldCenterY = (bounds.minY + bounds.maxY) / 2
  const safeCenterX = (MAP_SAFE_INSETS.left - MAP_SAFE_INSETS.right) / 2
  const safeCenterY = (MAP_SAFE_INSETS.top - MAP_SAFE_INSETS.bottom) / 2
  return {
    fit,
    offsetX: safeCenterX - worldCenterX * fit,
    offsetY: safeCenterY - worldCenterY * fit,
  }
}

export function overlapArea(a: Rect, b: Rect): number {
  const x = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return x > 0 && y > 0 ? x * y : 0
}

function candidatesFor(item: SettledTopic, scale: number): LabelPlacement[] {
  const cx = item.x * scale
  const cy = item.y * scale
  const r = renderRadius(item, scale) * scale
  const width = estimatedLabelWidth(item.topic.title)
  const halfW = width / 2
  const height = 15
  const diag = Math.round((r + 6) * 0.75)
  return [
    {
      dx: 0,
      dy: r + 13,
      anchor: 'middle',
      box: { left: cx - halfW, right: cx + halfW, top: cy + r + 2, bottom: cy + r + 2 + height },
    },
    {
      dx: 0,
      dy: -(r + 6),
      anchor: 'middle',
      box: { left: cx - halfW, right: cx + halfW, top: cy - r - 3 - height, bottom: cy - r - 3 },
    },
    {
      dx: r + 6,
      dy: 4,
      anchor: 'start',
      box: { left: cx + r + 4, right: cx + r + 4 + width, top: cy - height / 2, bottom: cy + height / 2 },
    },
    {
      dx: -(r + 6),
      dy: 4,
      anchor: 'end',
      box: { left: cx - r - 4 - width, right: cx - r - 4, top: cy - height / 2, bottom: cy + height / 2 },
    },
    {
      dx: diag,
      dy: diag + 10,
      anchor: 'start',
      box: { left: cx + diag - 2, right: cx + diag - 2 + width, top: cy + diag - 1, bottom: cy + diag - 1 + height },
    },
    {
      dx: -diag,
      dy: diag + 10,
      anchor: 'end',
      box: { left: cx - diag + 2 - width, right: cx - diag + 2, top: cy + diag - 1, bottom: cy + diag - 1 + height },
    },
    {
      dx: diag,
      dy: -(diag + 3),
      anchor: 'start',
      box: { left: cx + diag - 2, right: cx + diag - 2 + width, top: cy - diag - height, bottom: cy - diag },
    },
    {
      dx: -diag,
      dy: -(diag + 3),
      anchor: 'end',
      box: { left: cx - diag + 2 - width, right: cx - diag + 2, top: cy - diag - height, bottom: cy - diag },
    },
  ]
}

function overflowPenalty(box: Rect, viewport?: Rect): number {
  if (!viewport) return 0
  const left = Math.max(0, viewport.left - box.left)
  const right = Math.max(0, box.right - viewport.right)
  const top = Math.max(0, viewport.top - box.top)
  const bottom = Math.max(0, box.bottom - viewport.bottom)
  return (left + right + top + bottom) * 40
}

function candidatePenalty(
  candidate: { id: string; box: Rect },
  state: { placed: readonly Rect[]; topicBoxes: readonly { id: string; rect: Rect }[]; viewport?: Rect },
): number {
  let score = overflowPenalty(candidate.box, state.viewport)
  for (const other of state.placed) score += overlapArea(candidate.box, other) * 100
  for (const entry of state.topicBoxes) {
    if (entry.id !== candidate.id) score += overlapArea(candidate.box, entry.rect) * 8
  }
  return score
}

function pickPlacement(
  item: SettledTopic,
  scale: number,
  state: { placed: readonly Rect[]; topicBoxes: readonly { id: string; rect: Rect }[]; viewport?: Rect },
): LabelPlacement | undefined {
  const candidates = candidatesFor(item, scale)
  let best = candidates[0]
  let bestPenalty = Infinity
  for (const candidate of candidates) {
    const penalty = candidatePenalty({ id: item.id, box: candidate.box }, state)
    if (penalty >= bestPenalty) continue
    bestPenalty = penalty
    best = candidate
    if (penalty === 0) break
  }
  return best
}

export function placeTopicLabels(
  topics: readonly SettledTopic[],
  visibleIds: ReadonlySet<string>,
  options: { scale: number; avoid?: readonly Rect[]; viewport?: Rect },
): Map<string, LabelPlacement> {
  const { scale, avoid = [], viewport } = options
  const topicBoxes = topics.map(item => {
    const cx = item.x * scale
    const cy = item.y * scale
    const r = renderRadius(item, scale) * scale + 2
    return { id: item.id, rect: { left: cx - r, right: cx + r, top: cy - r, bottom: cy + r } }
  })
  const ordered = topics
    .filter(item => visibleIds.has(item.id))
    .sort((a, b) => b.degree - a.degree || a.topic.title.localeCompare(b.topic.title))
  const placed: Rect[] = [...avoid]
  const result = new Map<string, LabelPlacement>()
  for (const item of ordered) {
    const best = pickPlacement(item, scale, { placed, topicBoxes, viewport })
    if (!best) continue
    placed.push(best.box)
    result.set(item.id, best)
  }
  return result
}
