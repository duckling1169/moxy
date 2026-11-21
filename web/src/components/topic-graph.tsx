import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force'
import type { SimulationNodeDatum } from 'd3-force'
import { useEffect, useMemo, useRef, useState } from 'react'

import { matchesTopic, topicScore } from '@/components/learn-preview-data'
import type { Topic } from '@/components/learn-preview-data'

type Node = SimulationNodeDatum & { id: string; topic: Topic; radius: number; x: number; y: number }
type View = { x: number; y: number; scale: number }
type Point = { x: number; y: number; startX: number; startY: number; node?: Node; moved: boolean }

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
  const graph = useMemo(() => {
    const links = topics.flatMap(topic => [
      ...topic.parents.map(source => ({ source, target: topic.id, related: false })),
      ...topic.related.map(target => ({ source: topic.id, target, related: true })),
    ])
    const nodes: Node[] = topics.map(topic => ({
      id: topic.id,
      topic,
      x: NaN,
      y: NaN,
      radius: 3 + Math.sqrt(links.filter(link => link.source === topic.id || link.target === topic.id).length) * 2.4,
    }))
    const simulation = forceSimulation(nodes)
      .force(
        'link',
        forceLink<Node, { source: string | Node; target: string | Node; related: boolean }>(links)
          .id(node => node.id)
          .distance(65)
          .strength(link => (link.related ? 0.08 : 0.5)),
      )
      .force('charge', forceManyBody().strength(-150))
      .force(
        'collide',
        forceCollide<Node>().radius(node => node.radius + 12),
      )
      .force('center', forceCenter(0, 0))
      .stop()
    simulation.tick(260)
    return {
      nodes,
      links: links as unknown as { source: Node; target: Node; related: boolean }[],
      extentX: Math.max(...nodes.map(node => Math.abs(node.x) + node.radius + 30)),
      extentY: Math.max(...nodes.map(node => Math.abs(node.y) + node.radius + 30)),
    }
  }, [topics])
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
  const labels: { x: number; y: number; width: number; node: Node }[] = []
  for (const node of [...graph.nodes].sort((a, b) => b.radius - a.radius)) {
    if (node.radius < 7.5 && view.scale <= 1.8 && hover !== node.id && selected !== node.id) continue
    const x = node.x * scale
    const y = node.y * scale
    const gap = node.radius * scale + 5
    const width = node.topic.title.length * 6
    const candidates = [
      { x: x - width / 2, y: y + gap + 11 },
      { x: x - width / 2, y: y - gap },
      { x: x + gap, y: y + 4 },
      { x: x - gap - width, y: y + 4 },
      { x: x - width / 2, y: y + gap + 27 },
      { x: x - width / 2, y: y - gap - 16 },
      { x: x + gap, y: y + 20 },
      { x: x - gap - width, y: y - 12 },
    ]
    const position =
      candidates.find(candidate =>
        labels.every(
          label =>
            candidate.x > label.x + label.width + 3 ||
            candidate.x + width + 3 < label.x ||
            candidate.y > label.y + 15 ||
            candidate.y + 15 < label.y,
        ),
      ) ?? candidates[0]!
    labels.push({ ...position, width, node })
  }
  const focus = hover ?? selected
  const neighbours = new Set([
    focus,
    ...graph.links.flatMap(link => (link.source.id === focus ? [link.target.id] : link.target.id === focus ? [link.source.id] : [])),
  ])
  const bright = (node: Node) => (query.trim() ? matchesTopic(node.topic, query) : !focus || neighbours.has(node.id))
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
              strokeWidth={link.related ? 0.6 : 0.9}
              opacity={
                (query.trim() ? bright(link.source) || bright(link.target) : bright(link.source) && bright(link.target))
                  ? link.related
                    ? 0.12
                    : 0.3
                  : 0.035
              }
            />
          ))}
          {graph.nodes.map(node => {
            const score = topicScore(node.topic, topics)
            const color = `hsl(215 18% ${24 + score * 0.65}%)`
            const label = labels.find(label => label.node.id === node.id)
            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={node.topic.title}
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
                <circle r={Math.max(node.radius, 16 / scale)} fill="transparent" />
                {score >= 70 && <circle r={node.radius * 1.65} fill={color} opacity={0.09} />}
                <circle
                  r={node.radius}
                  fill={color}
                  stroke={selected === node.id ? '#e3e9f1' : 'transparent'}
                  strokeWidth={1.5 / scale}
                  className="group-focus-visible:stroke-ring"
                />
                {label && (
                  <text
                    x={label.x / scale - node.x}
                    y={label.y / scale - node.y}
                    fill="currentColor"
                    fontSize={11 / scale}
                    opacity={0.7}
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
      <button
        type="button"
        className="absolute right-3 bottom-2 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
        onClick={() => setView({ x: 0, y: 0, scale: 1 })}
      >
        Reset view
      </button>
    </div>
  )
}
