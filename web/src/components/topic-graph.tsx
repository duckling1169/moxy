import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { matchesTopic } from '@contracts/learn'
import type { LearnTopic } from '@contracts/learn'
import { PanelToggle } from '@/components/ui/panel-toggle'
import { connectedIds, linkOpacity, renderRadius, settleTopics, topicFill, topicTooltip } from '@/lib/topic-layout'
import type { SettledPrerequisite, SettledTopic } from '@/lib/topic-layout'

type View = { x: number; y: number; scale: number }
type Point = { x: number; y: number; startX: number; startY: number; topic?: SettledTopic; moved: boolean }

export function TopicGraph({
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
  const [size, setSize] = useState({ width: 600, height: 400 })
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 })
  const [hover, setHover] = useState<string | null>(null)
  const [, redraw] = useState(0)
  const graph = useMemo(() => settleTopics(topics), [topics])

  useEffect(() => {
    const element = svg.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      if (element.clientWidth && element.clientHeight) setSize({ width: element.clientWidth, height: element.clientHeight })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const fit = Math.min(size.width / (graph.extentX * 2), size.height / (graph.extentY * 2))
  const scale = fit * view.scale
  const focus = hover ?? selected
  const hasQuery = query.trim() !== ''
  const activeEdges = showPrerequisites ? [...graph.links, ...graph.prerequisites] : graph.links
  const neighbours = connectedIds(focus, activeEdges)
  const selectedNeighbours = connectedIds(selected, activeEdges)
  const bright = (item: SettledTopic) => (hasQuery ? matchesTopic(item.topic, query) : !focus || neighbours.has(item.id))
  const hasMatches = !hasQuery || graph.topics.some(item => matchesTopic(item.topic, query))
  const edgeVisible = (source: SettledTopic, target: SettledTopic) =>
    hasQuery ? bright(source) || bright(target) : bright(source) && bright(target)

  const zoom = (factor: number, x: number, y: number) =>
    setView(current => {
      const next = Math.min(8, Math.max(0.5, current.scale * factor))
      const ratio = next / current.scale
      return { scale: next, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio }
    })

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
  }, [])

  return (
    <div role="region" aria-label="Topic graph" className="relative min-h-0 flex-1 overflow-hidden bg-background">
      <svg
        ref={svg}
        className="h-full w-full touch-none select-none"
        viewBox={`${-size.width / 2} ${-size.height / 2} ${size.width} ${size.height}`}
        onPointerDown={event => {
          if (event.button !== 0) return
          const id = (event.target as Element).closest('[data-topic]')?.getAttribute('data-topic')
          const topic = graph.topics.find(item => item.id === id)
          pointers.current.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
            startX: event.clientX,
            startY: event.clientY,
            topic,
            moved: false,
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
            const before = Math.hypot(point.x - other.x, point.y - other.y)
            const after = Math.hypot(event.clientX - other.x, event.clientY - other.y)
            const box = event.currentTarget.getBoundingClientRect()
            if (before)
              zoom(after / before, (point.x + other.x) / 2 - box.left - box.width / 2, (point.y + other.y) / 2 - box.top - box.height / 2)
            point.moved = other.moved = true
          } else if (point.topic && point.moved) {
            point.topic.x += dx / scale
            point.topic.y += dy / scale
            redraw(value => value + 1)
          } else if (!point.topic) setView(current => ({ ...current, x: current.x + dx, y: current.y + dy }))
          point.x = event.clientX
          point.y = event.clientY
        }}
        onPointerUp={event => {
          const point = pointers.current.get(event.pointerId)
          if (point?.topic && !point.moved) onSelect(point.topic.id)
          pointers.current.delete(event.pointerId)
        }}
        onPointerCancel={event => pointers.current.delete(event.pointerId)}
      >
        <defs>
          <marker id="prerequisite-arrow" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 1.5 L 7 4 L 0 6.5 z" fill="currentColor" />
          </marker>
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${scale})`}>
          {graph.links.map((link, index) => (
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
            graph.prerequisites.map(link => (
              <PrerequisiteEdge
                key={`${link.source.id}->${link.target.id}`}
                link={link}
                scale={scale}
                opacity={edgeVisible(link.source, link.target) ? 0.5 : 0.06}
              />
            ))}
          {graph.topics.map(item => {
            const showLabel =
              item.degree >= 4 ||
              graph.topics.length <= 15 ||
              view.scale > 1.8 ||
              hover === item.id ||
              selectedNeighbours.has(item.id) ||
              (hasQuery && matchesTopic(item.topic, query))
            const dimOpacity = hasQuery ? 0.14 : 0.42
            return (
              <GraphTopic
                key={item.id}
                item={item}
                allTopics={graph.topics}
                scale={scale}
                selected={selected === item.id}
                opacity={bright(item) ? 1 : dimOpacity}
                showLabel={showLabel}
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

function PrerequisiteEdge({ link, scale, opacity }: { link: SettledPrerequisite; scale: number; opacity: number }) {
  const dx = link.target.x - link.source.x
  const dy = link.target.y - link.source.y
  const distance = Math.hypot(dx, dy)
  if (distance === 0) return null
  const sourceRadius = renderRadius(link.source, scale)
  const targetRadius = renderRadius(link.target, scale) + 2.5 / scale
  const trim = distance > sourceRadius + targetRadius
  return (
    <line
      data-prerequisite-link={`${link.source.id}->${link.target.id}`}
      x1={trim ? link.source.x + (dx / distance) * sourceRadius : link.source.x}
      y1={trim ? link.source.y + (dy / distance) * sourceRadius : link.source.y}
      x2={trim ? link.target.x - (dx / distance) * targetRadius : link.target.x}
      y2={trim ? link.target.y - (dy / distance) * targetRadius : link.target.y}
      stroke="currentColor"
      vectorEffect="non-scaling-stroke"
      strokeWidth={1.1}
      strokeDasharray="4 3"
      markerEnd="url(#prerequisite-arrow)"
      opacity={opacity}
    />
  )
}

function GraphTopic({
  item,
  allTopics,
  scale,
  selected,
  opacity,
  showLabel,
  onHover,
  onSelect,
}: {
  item: SettledTopic
  allTopics: readonly SettledTopic[]
  scale: number
  selected: boolean
  opacity: number
  showLabel: boolean
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
}) {
  const { color, unexplored, value } = topicFill(item.topic)
  const radius = renderRadius(item, scale)
  const hitRadius = Math.min(
    16 / scale,
    ...allTopics.filter(other => other !== item).map(other => Math.hypot(other.x - item.x, other.y - item.y) / 2),
  )
  const breadth = item.topic.breadth ?? 0
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={item.topic.title}
      aria-description={item.topic.due ? 'Review due' : undefined}
      aria-pressed={selected}
      data-topic={item.id}
      transform={`translate(${item.x},${item.y})`}
      opacity={opacity}
      className="group cursor-pointer outline-none"
      onPointerEnter={() => onHover(item.id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(item.id)}
      onBlur={() => onHover(null)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(item.id)
        }
      }}
    >
      <title>{topicTooltip(item.topic)}</title>
      <circle r={Math.max(radius, hitRadius)} fill="transparent" />
      {value >= 70 && <circle r={radius * 1.65} fill={color} opacity={0.09} />}
      {item.topic.subtopics.length > 0 && breadth > 0 && (
        <circle
          data-breadth-arc
          r={radius + 2.5 / scale}
          fill="none"
          stroke="var(--app-accent)"
          strokeOpacity={0.85}
          strokeWidth={1.4 / scale}
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${breadth} 100`}
          transform="rotate(-90)"
        />
      )}
      {item.topic.due && (
        <circle data-due-indicator r={radius + 3 / scale} fill="none" stroke="var(--warning)" strokeWidth={1.5 / scale} />
      )}
      <circle
        r={radius}
        fill={color}
        fillOpacity={unexplored ? 0.8 : 1}
        stroke={selected ? 'var(--app-accent)' : 'color-mix(in srgb, var(--app-accent) 40%, var(--border))'}
        strokeWidth={(selected ? 1.75 : 0.9) / scale}
        className="group-focus-visible:stroke-ring"
      />
      {showLabel && (
        <text
          y={radius + 13 / scale}
          textAnchor="middle"
          fill="currentColor"
          fontSize={11 / scale}
          opacity={unexplored ? 0.72 : 0.88}
          className="pointer-events-none"
        >
          {item.topic.title}
        </text>
      )}
    </g>
  )
}
