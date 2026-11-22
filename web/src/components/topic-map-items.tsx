import { prerequisiteSegment, renderRadius, topicFill, topicHitRadius, topicTooltip } from '@/lib/topic-layout'
import type { SettledPrerequisite, SettledTopic } from '@/lib/topic-layout'
import type { LabelPlacement } from '@/lib/topic-view'

export function PrerequisiteEdge({ link, scale, opacity }: { link: SettledPrerequisite; scale: number; opacity: number }) {
  const segment = prerequisiteSegment(link, scale)
  if (!segment) return null
  return (
    <line
      data-prerequisite-link={`${link.source.id}->${link.target.id}`}
      {...segment}
      stroke="currentColor"
      vectorEffect="non-scaling-stroke"
      strokeWidth={1.1}
      strokeDasharray="4 3"
      markerEnd="url(#prerequisite-arrow)"
      opacity={opacity}
    />
  )
}

export function MapTopic({
  item,
  allTopics,
  scale,
  selected,
  opacity,
  label,
  onHover,
  onSelect,
}: {
  item: SettledTopic
  allTopics: readonly SettledTopic[]
  scale: number
  selected: boolean
  opacity: number
  label: LabelPlacement | undefined
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
}) {
  const { color, unexplored, value } = topicFill(item.topic)
  const radius = renderRadius(item, scale)
  const hitRadius = topicHitRadius(item, allTopics, scale)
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
      {item.topic.due && <circle data-due-indicator r={radius + 3 / scale} fill="none" stroke="var(--warning)" strokeWidth={1.5 / scale} />}
      <circle
        r={radius}
        fill={color}
        fillOpacity={unexplored ? 0.8 : 1}
        stroke={selected ? 'var(--app-accent)' : 'color-mix(in srgb, var(--app-accent) 40%, var(--border))'}
        strokeWidth={(selected ? 1.75 : 0.9) / scale}
        className="group-focus-visible:stroke-ring"
      />
      {label && (
        <text
          data-topic-label={item.id}
          x={label.dx / scale}
          y={label.dy / scale}
          textAnchor={label.anchor}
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
