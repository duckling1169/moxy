import type { SimulationNodeDatum } from 'd3-force'

import type { LearnTopic } from '@contracts/learn'
import { relativeTime } from './format'
import { topicStatus } from './topic-list'
import { createTopicSimulation } from './topic-simulation'
import type { TopicMapData } from './topic-simulation'

export const AREA_CREDIT = 'Areas follow the ten main classes of the Dewey Decimal Classification. DDC is a trademark of OCLC.'

export type SettledTopic = SimulationNodeDatum & {
  id: string
  topic: LearnTopic
  degree: number
  radius: number
  x: number
  y: number
}

export type SettledPrerequisite = { source: SettledTopic; target: SettledTopic }

export type MapBounds = { minX: number; maxX: number; minY: number; maxY: number }

export function estimatedLabelWidth(title: string): number {
  return Math.max(44, title.length * 6.8 + 12)
}

export function settleTopics(topics: readonly LearnTopic[], options?: { aspect?: number }): TopicMapData {
  const sim = createTopicSimulation(topics, options)
  return {
    topics: sim.topics,
    links: sim.links,
    prerequisites: sim.prerequisites,
    bounds: sim.bounds,
    extentX: sim.extentX,
    extentY: sim.extentY,
  }
}

export function renderRadius(item: SettledTopic, scale: number): number {
  const minPx = item.degree < 3 ? 3.5 : Math.min(11, 4.5 + item.degree * 0.9)
  return Math.max(item.radius, minPx / scale)
}

export function topicHitRadius(item: SettledTopic, allTopics: readonly SettledTopic[], scale: number): number {
  return Math.min(16 / scale, ...allTopics.filter(other => other !== item).map(other => Math.hypot(other.x - item.x, other.y - item.y) / 2))
}

export function prerequisiteSegment(link: SettledPrerequisite, scale: number): { x1: number; y1: number; x2: number; y2: number } | null {
  const dx = link.target.x - link.source.x
  const dy = link.target.y - link.source.y
  const distance = Math.hypot(dx, dy)
  if (distance === 0) return null
  const sourceRadius = renderRadius(link.source, scale)
  const targetRadius = renderRadius(link.target, scale) + 2.5 / scale
  if (distance <= sourceRadius + targetRadius) {
    return { x1: link.source.x, y1: link.source.y, x2: link.target.x, y2: link.target.y }
  }
  const ux = dx / distance
  const uy = dy / distance
  return {
    x1: link.source.x + ux * sourceRadius,
    y1: link.source.y + uy * sourceRadius,
    x2: link.target.x - ux * targetRadius,
    y2: link.target.y - uy * targetRadius,
  }
}

type TopicVisual = {
  color: string
  stroke: string
  arcColor: string
  unexplored: boolean
  value: number
}

export function topicFill(topic: LearnTopic): TopicVisual {
  const isParent = topic.subtopics.length > 0
  const value = isParent ? (topic.depth ?? 0) : (topic.score ?? 0)
  const status = topicStatus(topic)
  if (status === 'proficient') {
    return {
      color: 'color-mix(in srgb, var(--success) 85%, var(--background))',
      stroke: 'color-mix(in srgb, var(--success) 60%, var(--border))',
      arcColor: 'var(--success)',
      unexplored: false,
      value,
    }
  }
  if (status === 'limited') {
    const mix = Math.round(38 + value * 0.5)
    return {
      color: `color-mix(in srgb, var(--warning) ${mix}%, var(--background))`,
      stroke: 'color-mix(in srgb, var(--warning) 55%, var(--border))',
      arcColor: 'var(--warning)',
      unexplored: false,
      value,
    }
  }
  return {
    color: 'color-mix(in srgb, var(--muted-foreground) 22%, var(--background))',
    stroke: 'var(--topic-outline)',
    arcColor: 'var(--muted-foreground)',
    unexplored: true,
    value,
  }
}

export function topicTooltip(topic: LearnTopic): string {
  if (topic.subtopics.length > 0) return `${topic.title}: Breadth ${topic.breadth ?? 0}% · Depth ${topic.depth ?? 0}`
  return `${topic.title}: ${topic.score ?? 0}/100${topic.due ? ' · Review due' : ''}`
}

export function linkOpacity(visible: boolean, related: boolean): number {
  if (!visible) return 0.035
  return related ? 0.12 : 0.3
}

export function connectedIds(focus: string | null, links: readonly { source: SettledTopic; target: SettledTopic }[]): Set<string | null> {
  if (!focus) return new Set()
  return new Set([
    focus,
    ...links.flatMap(link => {
      if (link.source.id === focus) return [link.target.id]
      if (link.target.id === focus) return [link.source.id]
      return []
    }),
  ])
}

function topicProgressScore(topic: LearnTopic): number {
  if (topic.score !== null) return topic.score
  if (topic.breadth === 100 && topic.depth === 100) return 100
  return topic.depth ?? 0
}

export function nextUpTopics(topic: LearnTopic, topics: readonly LearnTopic[]): LearnTopic[] {
  if (topic.prerequisites.length === 0) return []
  const byId = new Map(topics.map(item => [item.id, item]))
  const visited = new Set<string>([topic.id])
  const queue = [...topic.prerequisites]
  const candidates: LearnTopic[] = []
  for (const currentId of queue) {
    if (visited.has(currentId)) continue
    visited.add(currentId)
    const item = byId.get(currentId)
    if (!item) continue
    candidates.push(item)
    queue.push(...item.prerequisites)
  }
  return candidates
    .filter(candidate => {
      if (topicProgressScore(candidate) >= 100) return false
      return candidate.prerequisites.every(prereqId => {
        const prereq = byId.get(prereqId)
        return prereq !== undefined && topicProgressScore(prereq) >= 100
      })
    })
    .sort((a, b) => topicProgressScore(a) - topicProgressScore(b) || a.title.localeCompare(b.title))
    .slice(0, 3)
}

export function testedAgo(iso: string, nowMs = Date.now()): string {
  return `Tested ${relativeTime(iso, nowMs)}`
}
