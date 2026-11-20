import { useLayoutEffect, useRef, useState } from 'react'
import type { Topic } from '@/components/topic-map-data'

type Position = { topic: Topic; x: number; y: number; from?: string }

export function TopicNeighborhood({
  topics,
  topic,
  related,
  onSelect,
}: {
  topics: Topic[]
  topic: Topic
  related: Topic[]
  onSelect: (id: string) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const wide = width >= 500
  const step = (width - 24) / 3
  const nodeWidth = step - 20
  useLayoutEffect(() => {
    const element = container.current!
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const positions: Position[] = []
  let row = 0
  function branch(node: Topic, depth: number, from?: string) {
    const position = { topic: node, x: wide ? depth * step + 12 : depth * 28 + 12, y: row * 58 + 12, from }
    positions.push(position)
    const children = depth < 2 ? topics.filter(item => item.parent === node.id) : []
    if (!wide || !children.length) row++
    for (const child of children) branch(child, depth + 1, node.id)
    if (wide && children.length) {
      const descendants = positions.filter(item => item.from === node.id)
      position.y = (descendants[0]!.y + descendants.at(-1)!.y) / 2
    }
  }
  branch(topic, 0)
  const height = Math.max(180, row * 58 + 12)
  const parent = topics.find(item => item.id === topic.parent)
  return (
    <section aria-label="Topic map" className="min-w-0">
      <p className="mb-3 text-xs text-muted-foreground">Solid lines: subtopics. Dashed lines: related ideas.</p>
      {parent && (
        <button className="mb-3 min-h-9 text-sm underline underline-offset-4" onClick={() => onSelect(parent.id)}>
          Parent: {parent.title}
        </button>
      )}
      <div ref={container} className="relative overflow-hidden rounded-md border bg-card" style={{ height }}>
        <svg className="pointer-events-none absolute inset-0 h-full w-full text-border" aria-hidden="true">
          {positions
            .filter(item => item.from)
            .map(item => {
              const from = positions.find(node => node.topic.id === item.from)!
              const startX = wide ? from.x + nodeWidth : from.x + 10
              const startY = wide ? from.y + 24 : from.y + 48
              const endX = item.x
              const endY = item.y + 24
              return (
                <path
                  key={item.topic.id}
                  d={`M ${startX} ${startY} H ${wide ? endX - 14 : startX} V ${endY} H ${endX}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
              )
            })}
          {positions.flatMap(item =>
            item.topic.related.flatMap(id => {
              const target = positions.find(node => node.topic.id === id)
              return target
                ? [
                    <path
                      key={`${item.topic.id}-${id}`}
                      d={`M ${item.x + 80} ${item.y + 44} Q ${item.x + 185} ${target.y + 65} ${target.x + 80} ${target.y + 44}`}
                      fill="none"
                      stroke="currentColor"
                      strokeDasharray="4 4"
                    />,
                  ]
                : []
            }),
          )}
        </svg>
        {positions.map(item => {
          const count = topics.filter(node => node.parent === item.topic.id).length
          return (
            <button
              key={item.topic.id}
              aria-label={item.topic.title}
              onClick={() => onSelect(item.topic.id)}
              aria-current={item.topic.id === topic.id || undefined}
              title={item.topic.title}
              className={`absolute flex h-12 items-center justify-between gap-2 rounded-md border bg-background px-3 py-1 text-left text-sm leading-4 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring ${item.topic.id === topic.id ? 'border-foreground font-semibold' : ''}`}
              style={{ left: item.x, top: item.y, width: wide ? nodeWidth : `calc(100% - ${item.x + 12}px)` }}
            >
              <span className="line-clamp-2 wrap-anywhere">{item.topic.title}</span>
              {count > 0 && (
                <span className="text-xs text-muted-foreground" aria-label={`${count} subtopics`}>
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {related.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Related</span>
          {related.map(item => (
            <button
              key={item.id}
              className="min-h-10 rounded-md border border-dashed px-3 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => onSelect(item.id)}
            >
              {item.title}
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Select a branch to explore further. This map organizes topics; it does not measure mastery.
      </p>
    </section>
  )
}
