import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { matchesTopic } from '@contracts/learn'
import type { LearnTopic } from '@contracts/learn'
import { MapTopic, PrerequisiteEdge } from '@/components/topic-map-items'
import { PanelToggle } from '@/components/ui/panel-toggle'
import { connectedIds, linkOpacity } from '@/lib/topic-layout'
import type { SettledTopic } from '@/lib/topic-layout'
import { createTopicSimulation } from '@/lib/topic-simulation'
import { fitMapView, placeTopicLabels, zoomControlsBox } from '@/lib/topic-view'

type View = { x: number; y: number; scale: number }
type Point = {
  x: number
  y: number
  startX: number
  startY: number
  topic?: SettledTopic
  targetX: number
  targetY: number
  moved: boolean
  dragging: boolean
}

const sessionPositions = new Map<string, { x: number; y: number }>()

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function savePositions(nodes: readonly SettledTopic[]): void {
  sessionPositions.clear()
  for (const node of nodes) sessionPositions.set(node.id, { x: node.x, y: node.y })
}

export function TopicMap({
  topics,
  selected,
  query,
  showPrerequisites = false,
  onSelect,
}: {
  topics: LearnTopic[]
  selected: string | null
  query: string
  showPrerequisites?: boolean
  onSelect: (id: string) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const raf = useRef<number | null>(null)
  const [size, setSize] = useState({ width: 600, height: 400 })
  const [initialAspect, setInitialAspect] = useState<number | null>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 })
  const [hover, setHover] = useState<string | null>(null)
  const [, redraw] = useState(0)

  const map = useMemo(() => {
    const canReuse = sessionPositions.size === topics.length && topics.every(topic => sessionPositions.has(topic.id))
    return createTopicSimulation(topics, {
      aspect: initialAspect ?? 1.35,
      saved: canReuse ? sessionPositions : undefined,
    })
  }, [topics, initialAspect])

  useEffect(() => {
    const element = svg.current
    if (!element) return
    const update = () => {
      if (!element.clientWidth || !element.clientHeight) return
      setSize({ width: element.clientWidth, height: element.clientHeight })
      setInitialAspect(current => current ?? element.clientWidth / element.clientHeight)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const stopLoop = useCallback(() => {
    if (raf.current !== null) {
      cancelAnimationFrame(raf.current)
      raf.current = null
    }
  }, [])

  const ensureLoop = useCallback(() => {
    if (raf.current !== null) return
    const tick = () => {
      const active = map.step()
      savePositions(map.topics)
      redraw(value => value + 1)
      if (active) raf.current = requestAnimationFrame(tick)
      else raf.current = null
    }
    raf.current = requestAnimationFrame(tick)
  }, [map])

  useEffect(() => {
    return () => {
      stopLoop()
      savePositions(map.topics)
      map.stop()
    }
  }, [map, stopLoop])

  const { fit, offsetX, offsetY } = fitMapView(map.bounds, size)
  const scale = fit * view.scale
  const focus = hover ?? selected
  const hasQuery = query.trim() !== ''
  const activeEdges = showPrerequisites ? [...map.links, ...map.prerequisites] : map.links
  const neighbours = connectedIds(focus, activeEdges)
  const selectedNeighbours = connectedIds(selected, activeEdges)
  const bright = (item: SettledTopic) => (hasQuery ? matchesTopic(item.topic, query) : !focus || neighbours.has(item.id))
  const hasMatches = !hasQuery || map.topics.some(item => matchesTopic(item.topic, query))
  const edgeVisible = (source: SettledTopic, target: SettledTopic) =>
    hasQuery ? bright(source) || bright(target) : bright(source) && bright(target)

  const zoom = useCallback(
    (factor: number, x: number, y: number) =>
      setView(current => {
        const next = Math.min(8, Math.max(0.5, current.scale * factor))
        const ratio = next / current.scale
        const px = x - offsetX
        const py = y - offsetY
        return { scale: next, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio }
      }),
    [offsetX, offsetY],
  )

  useEffect(() => {
    const element = svg.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = element.getBoundingClientRect()
      zoom(Math.exp(-event.deltaY * 0.002), event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [zoom])

  const finishDrag = (point: Point) => {
    if (!point.topic || !point.dragging) return
    const reduced = prefersReducedMotion()
    point.dragging = false
    map.endDrag(point.topic, reduced)
    savePositions(map.topics)
    if (reduced) redraw(value => value + 1)
    else ensureLoop()
  }

  const releasePointer = (pointerId: number, allowSelect: boolean) => {
    const point = pointers.current.get(pointerId)
    if (!point) return
    finishDrag(point)
    if (allowSelect && point.topic && !point.moved) onSelect(point.topic.id)
    pointers.current.delete(pointerId)
  }

  const visibleLabelIds = new Set(
    map.topics
      .filter(
        item =>
          item.degree >= 4 ||
          map.topics.length <= 15 ||
          view.scale > 1.8 ||
          hover === item.id ||
          selectedNeighbours.has(item.id) ||
          (hasQuery && matchesTopic(item.topic, query)),
      )
      .map(item => item.id),
  )
  const translateX = offsetX + view.x
  const translateY = offsetY + view.y
  const labels = placeTopicLabels(map.topics, visibleLabelIds, {
    scale,
    avoid: [zoomControlsBox(size, { x: translateX, y: translateY })],
    viewport: {
      left: -size.width / 2 + 6 - translateX,
      right: size.width / 2 - 6 - translateX,
      top: -size.height / 2 + 6 - translateY,
      bottom: size.height / 2 - 6 - translateY,
    },
  })

  return (
    <div role="region" aria-label="Topic map" className="relative min-h-0 flex-1 overflow-hidden bg-background">
      <svg
        ref={svg}
        className="h-full w-full touch-none select-none"
        viewBox={`${-size.width / 2} ${-size.height / 2} ${size.width} ${size.height}`}
        onPointerDown={event => {
          if (event.button !== 0) return
          const id = (event.target as Element).closest('[data-topic]')?.getAttribute('data-topic')
          const topic = map.topics.find(item => item.id === id)
          pointers.current.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
            startX: event.clientX,
            startY: event.clientY,
            topic,
            targetX: topic?.x ?? 0,
            targetY: topic?.y ?? 0,
            moved: false,
            dragging: false,
          })
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          const point = pointers.current.get(event.pointerId)
          if (!point) return
          const dx = event.clientX - point.x
          const dy = event.clientY - point.y
          point.moved ||= Math.hypot(event.clientX - point.startX, event.clientY - point.startY) > 5
          const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1]
          if (other) {
            finishDrag(point)
            finishDrag(other)
            const before = Math.hypot(point.x - other.x, point.y - other.y)
            const after = Math.hypot(event.clientX - other.x, event.clientY - other.y)
            const box = event.currentTarget.getBoundingClientRect()
            if (before)
              zoom(after / before, (point.x + other.x) / 2 - box.left - box.width / 2, (point.y + other.y) / 2 - box.top - box.height / 2)
            point.moved = other.moved = true
          } else if (point.topic && point.moved) {
            const reduced = prefersReducedMotion()
            if (!point.dragging) {
              point.dragging = true
              point.targetX = point.topic.x
              point.targetY = point.topic.y
              map.startDrag(point.topic)
            }
            point.targetX += dx / scale
            point.targetY += dy / scale
            map.moveDrag(point.topic, { x: point.targetX, y: point.targetY }, reduced)
            savePositions(map.topics)
            if (reduced) redraw(value => value + 1)
            else ensureLoop()
          } else if (!point.topic) setView(current => ({ ...current, x: current.x + dx, y: current.y + dy }))
          point.x = event.clientX
          point.y = event.clientY
        }}
        onPointerUp={event => releasePointer(event.pointerId, true)}
        onPointerCancel={event => releasePointer(event.pointerId, false)}
      >
        <defs>
          <marker
            id="prerequisite-arrow"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth={8 / scale}
            markerHeight={8 / scale}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M 0 1.5 L 7 4 L 0 6.5 z" fill="currentColor" />
          </marker>
        </defs>
        <g transform={`translate(${offsetX + view.x},${offsetY + view.y}) scale(${scale})`}>
          {map.links.map((link, index) => (
            <line
              key={index}
              x1={link.source.x}
              y1={link.source.y}
              x2={link.target.x}
              y2={link.target.y}
              stroke="currentColor"
              vectorEffect="non-scaling-stroke"
              strokeWidth={link.related ? 0.6 : 0.9}
              opacity={linkOpacity(edgeVisible(link.source, link.target), link.related)}
            />
          ))}
          {showPrerequisites &&
            map.prerequisites.map(link => (
              <PrerequisiteEdge
                key={`${link.source.id}->${link.target.id}`}
                link={link}
                scale={scale}
                opacity={edgeVisible(link.source, link.target) ? 0.55 : 0.08}
              />
            ))}
          {map.topics.map(item => {
            const dimOpacity = hasQuery ? 0.14 : 0.42
            return (
              <MapTopic
                key={item.id}
                item={item}
                allTopics={map.topics}
                scale={scale}
                selected={selected === item.id}
                opacity={bright(item) ? 1 : dimOpacity}
                label={labels.get(item.id)}
                onHover={setHover}
                onSelect={onSelect}
              />
            )
          })}
        </g>
      </svg>
      {!hasMatches && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <div className="rounded-md border bg-popover/95 px-3 py-2 text-xs text-muted-foreground">No matching topics.</div>
        </div>
      )}
      <div className="absolute right-3 bottom-3 z-20 flex items-center gap-0.5 rounded-md border bg-popover/95 p-0.5 shadow-sm">
        <PanelToggle label="Zoom in" onClick={() => zoom(1.3, 0, 0)}>
          <Plus />
        </PanelToggle>
        <PanelToggle label="Zoom out" onClick={() => zoom(1 / 1.3, 0, 0)}>
          <Minus />
        </PanelToggle>
        <PanelToggle label="Reset view" onClick={() => setView({ x: 0, y: 0, scale: 1 })}>
          <RotateCcw />
        </PanelToggle>
      </div>
    </div>
  )
}
