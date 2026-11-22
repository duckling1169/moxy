import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force'

import type { LearnTopic } from '@contracts/learn'

export const AREA_CREDIT = 'Areas follow the ten main classes of the Dewey Decimal Classification. DDC is a trademark of OCLC.'

export type SettledTopic = SimulationNodeDatum & {
  id: string
  topic: LearnTopic
  degree: number
  radius: number
  x: number
  y: number
}

type Link = SimulationLinkDatum<SettledTopic> & { related: boolean }
type SettledLink = { source: SettledTopic; target: SettledTopic; related: boolean }
export type SettledPrerequisite = { source: SettledTopic; target: SettledTopic }

function buildRawLinks(
  topics: readonly LearnTopic[],
  topicIds: ReadonlySet<string>,
): { source: string; target: string; related: boolean }[] {
  const related = topics.flatMap(topic =>
    topic.related
      .filter(target => target !== topic.id && topicIds.has(target))
      .map(target => ({ source: topic.id, target, related: true })),
  )
  const subtopics = topics.flatMap(topic => [
    ...topic.parents
      .filter(source => source !== topic.id && topicIds.has(source))
      .map(source => ({ source, target: topic.id, related: false })),
    ...topic.subtopics
      .filter(target => target !== topic.id && topicIds.has(target))
      .map(target => ({ source: topic.id, target, related: false })),
  ])
  return [...related, ...subtopics]
}

export type MapBounds = { minX: number; maxX: number; minY: number; maxY: number }

export function estimatedLabelWidth(title: string): number {
  return Math.max(44, title.length * 6.8 + 12)
}

function labelHalfWidth(title: string): number {
  return estimatedLabelWidth(title) / 2
}

function separateLabeledPairs(labeled: readonly SettledTopic[], alpha: number): void {
  for (let i = 0; i < labeled.length; i++) {
    const a = labeled[i]
    if (!a) continue
    for (let j = i + 1; j < labeled.length; j++) {
      const b = labeled[j]
      if (!b) continue
      nudgePair(a, b, alpha)
    }
  }
}

function nudgePair(a: SettledTopic, b: SettledTopic, alpha: number): void {
  const padX = labelHalfWidth(a.topic.title) + labelHalfWidth(b.topic.title) + 16
  const padY = a.radius + b.radius + 36
  const dx = b.x - a.x
  const dy = b.y - a.y
  const overlapX = padX - Math.abs(dx)
  const overlapY = padY - Math.abs(dy)
  if (overlapX <= 0 || overlapY <= 0) return
  const step = Math.max(0.25, alpha) * 0.5
  if (overlapY <= overlapX) {
    const sign = dy >= 0 ? 1 : -1
    const shift = overlapY * step
    a.y -= sign * shift
    b.y += sign * shift
    return
  }
  const sign = dx >= 0 ? 1 : -1
  const shift = overlapX * step
  a.x -= sign * shift
  b.x += sign * shift
}

function computeBounds(nodes: readonly SettledTopic[], alwaysLabeled: (node: SettledTopic) => boolean): MapBounds {
  const xs = nodes.flatMap(node => {
    const padX = alwaysLabeled(node) ? labelHalfWidth(node.topic.title) : node.radius + 16
    return [node.x - padX, node.x + padX]
  })
  const ys = nodes.flatMap(node => {
    const padBottom = alwaysLabeled(node) ? node.radius + 26 : node.radius + 16
    return [node.y - node.radius - 16, node.y + padBottom]
  })
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  }
}

export function settleTopics(topics: readonly LearnTopic[]) {
  if (topics.length === 0) {
    return {
      topics: [] as SettledTopic[],
      links: [] as SettledLink[],
      prerequisites: [] as SettledPrerequisite[],
      bounds: { minX: -30, maxX: 30, minY: -30, maxY: 30 },
      extentX: 30,
      extentY: 30,
    }
  }
  const topicIds = new Set(topics.map(topic => topic.id))
  const rawLinks = buildRawLinks(topics, topicIds)
  const links: Link[] = [...new Map(rawLinks.map(link => [JSON.stringify([link.source, link.target].sort()), link])).values()]
  const nodes: SettledTopic[] = topics.map(topic => {
    const degree = links.filter(link => link.source === topic.id || link.target === topic.id).length
    return { id: topic.id, topic, x: NaN, y: NaN, degree, radius: degree < 3 ? 3 + degree : degree * 4 }
  })
  const alwaysLabeled = (node: SettledTopic) => topics.length <= 15 || node.degree >= 4
  const labeledNodes = nodes.filter(alwaysLabeled)
  forceSimulation(nodes)
    .force(
      'link',
      forceLink<SettledTopic, Link>(links)
        .id(node => node.id)
        .distance(link => 180 + ((link.source as SettledTopic).degree + (link.target as SettledTopic).degree) * 22)
        .strength(link => (link.related ? 0.2 : 0.3)),
    )
    .force(
      'charge',
      forceManyBody<SettledTopic>().strength(node => -180 * (node.degree + 1) ** 1.4),
    )
    .force(
      'collide',
      forceCollide<SettledTopic>()
        .radius(node => node.radius + (node.degree >= 4 ? Math.hypot(node.topic.title.length * 7, 30) / 2 + 35 : 48))
        .iterations(3),
    )
    .force('labelCollide', alpha => separateLabeledPairs(labeledNodes, alpha))
    .force('center', forceCenter(0, 0))
    .force('x', forceX(0).strength(0.015))
    .force('y', forceY(0).strength(0.015))
    .alphaDecay(0.012)
    .stop()
    .tick(700)

  const byId = new Map(nodes.map(node => [node.id, node]))
  const prerequisites: SettledPrerequisite[] = topics.flatMap(topic => {
    const target = byId.get(topic.id)
    if (!target) return []
    return topic.prerequisites.flatMap(prereqId => {
      const source = byId.get(prereqId)
      return source && source !== target ? [{ source, target }] : []
    })
  })
  const bounds = computeBounds(nodes, alwaysLabeled)

  return {
    topics: nodes,
    links: links as SettledLink[],
    prerequisites,
    bounds,
    extentX: Math.max(30, (bounds.maxX - bounds.minX) / 2),
    extentY: Math.max(30, (bounds.maxY - bounds.minY) / 2),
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

export function topicFill(topic: LearnTopic): { color: string; unexplored: boolean; value: number } {
  const isParent = topic.subtopics.length > 0
  const value = isParent ? (topic.depth ?? 0) : (topic.score ?? 0)
  const unexplored = isParent ? (topic.breadth ?? 0) === 0 && value === 0 : value === 0
  const mix = unexplored ? 22 : 34 + value * 0.66
  return { color: `color-mix(in srgb, var(--app-accent) ${mix}%, var(--background))`, unexplored, value }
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
  const elapsedMs = Math.max(0, nowMs - Date.parse(iso))
  const minutes = Math.floor(elapsedMs / 60_000)
  if (minutes < 1) return 'Tested just now'
  if (minutes < 60) return `Tested ${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Tested ${hours}h ago`
  return `Tested ${Math.floor(hours / 24)}d ago`
}
