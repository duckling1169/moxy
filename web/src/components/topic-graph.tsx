import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { PanelToggle } from '@/components/ui/panel-toggle'
import { matchesTopic, topicScore } from '@/lib/learn-data'
import type { Topic } from '@/lib/learn-data'
import { settleTopics } from '@/lib/topic-layout'
import type { TopicNode } from '@/lib/topic-layout'

type View = { x: number; y: number; scale: number }
type Point = { x: number; y: number; startX: number; startY: number; node?: TopicNode; moved: boolean }

function renderRadius(node: TopicNode, scale: number): number {
  const minPx = node.degree < 3 ? 3.5 : Math.min(11, 4.5 + node.degree * 0.9)
  return Math.max(node.radius, minPx / scale)
}

export function TopicGraph({
  topics,
  selected,
  query,
  onSelect,
}: {
  topics: Topic[]
  selected: string | null
  query: string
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
  const neighbours = new Set([
    focus,
    ...graph.links.flatMap(link => {
      if (link.source.id === focus) return [link.target.id]
      if (link.target.id === focus) return [link.source.id]
      return []
    }),
  ])
  const selectedNeighbours = new Set(
    selected
      ? [
          selected,
          ...graph.links.flatMap(link => {
            if (link.source.id === selected) return [link.target.id]
            if (link.target.id === selected) return [link.source.id]
            return []
          }),
        ]
      : [],
  )
  const bright = (node: TopicNode) => (hasQuery ? matchesTopic(node.topic, query) : !focus || neighbours.has(node.id))
  const hasMatches = !hasQuery || graph.nodes.some(node => matchesTopic(node.topic, query))
  const linkOpacity = (link: (typeof graph.links)[number]) => {
    const visible = hasQuery ? bright(link.source) || bright(link.target) : bright(link.source) && bright(link.target)
    if (!visible) return 0.035
    return link.related ? 0.12 : 0.3
  }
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
          const id = (event.target as Element).closest('[data-node]')?.getAttribute('data-node')
          const node = graph.nodes.find(node => node.id === id)
          pointers.current.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
            startX: event.clientX,
            startY: event.clientY,
            node,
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
          } else if (point.node && point.moved) {
            point.node.x += dx / scale
            point.node.y += dy / scale
            redraw(value => value + 1)
          } else if (!point.node) setView(current => ({ ...current, x: current.x + dx, y: current.y + dy }))
          point.x = event.clientX
          point.y = event.clientY
        }}
        onPointerUp={event => {
          const point = pointers.current.get(event.pointerId)
          if (point?.node && !point.moved) onSelect(point.node.id)
          pointers.current.delete(event.pointerId)
        }}
        onPointerCancel={event => pointers.current.delete(event.pointerId)}
      >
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
              opacity={linkOpacity(link)}
            />
          ))}
          {graph.nodes.map(node => {
            const score = topicScore(node.topic, topics)
            const radius = renderRadius(node, scale)
            const hitRadius = Math.min(
              16 / scale,
              ...graph.nodes.filter(other => other !== node).map(other => Math.hypot(other.x - node.x, other.y - node.y) / 2),
            )
            const color = `color-mix(in srgb, var(--app-accent) ${28 + score * 0.72}%, var(--background))`
            const showLabel =
              node.degree >= 4 ||
              view.scale > 1.8 ||
              hover === node.id ||
              selectedNeighbours.has(node.id) ||
              (hasQuery && matchesTopic(node.topic, query))
            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={node.topic.title}
                aria-description={node.topic.due ? 'Review due' : undefined}
                aria-pressed={selected === node.id}
                data-node={node.id}
                transform={`translate(${node.x},${node.y})`}
                opacity={bright(node) ? 1 : 0.14}
                className="group cursor-pointer outline-none"
                onPointerEnter={() => setHover(node.id)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(node.id)}
                onBlur={() => setHover(null)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelect(node.id)
                  }
                }}
              >
                <title>
                  {node.topic.title}: {score}/100{node.topic.due ? ' · Review due' : ''}
                </title>
                <circle r={Math.max(radius, hitRadius)} fill="transparent" />
                {score >= 70 && <circle r={radius * 1.65} fill={color} opacity={0.09} />}
                {node.topic.due && (
                  <circle data-due-indicator r={radius + 3 / scale} fill="none" stroke="var(--warning)" strokeWidth={1.5 / scale} />
                )}
                <circle
                  r={radius}
                  fill={color}
                  stroke={selected === node.id ? 'var(--app-accent)' : 'transparent'}
                  strokeWidth={1.5 / scale}
                  className="group-focus-visible:stroke-ring"
                />
                {showLabel && (
                  <text
                    y={radius + 13 / scale}
                    textAnchor="middle"
                    fill="currentColor"
                    fontSize={11 / scale}
                    opacity={0.78}
                    className="pointer-events-none"
                  >
                    {node.topic.title}
                  </text>
                )}
              </g>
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
