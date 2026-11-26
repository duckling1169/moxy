import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import type { Simulation, SimulationLinkDatum } from 'd3-force'

import type { LearnTopic } from '@contracts/learn'
import type { MapBounds, SettledPrerequisite, SettledTopic } from './topic-layout'
import { estimatedLabelWidth } from './topic-layout'
import { buildRawLinks, seedHierarchicalPositions } from './topic-seed'
import type { SavedPositions } from './topic-seed'

export type TopicLink = SimulationLinkDatum<SettledTopic> & { related: boolean }
export type SettledLink = { source: SettledTopic; target: SettledTopic; related: boolean }

export type TopicMapData = {
  topics: SettledTopic[]
  links: SettledLink[]
  prerequisites: SettledPrerequisite[]
  bounds: MapBounds
  extentX: number
  extentY: number
}

export type TopicSimulation = TopicMapData & {
  startDrag: (node: SettledTopic) => void
  moveDrag: (node: SettledTopic, pos: { x: number; y: number }, reducedMotion: boolean) => void
  endDrag: (node: SettledTopic, reducedMotion: boolean) => void
  step: () => boolean
  stop: () => void
}

function labelHalfWidth(title: string): number {
  return estimatedLabelWidth(title) / 2
}

function nudgePair(a: SettledTopic, b: SettledTopic, alpha: number): void {
  const padX = labelHalfWidth(a.topic.title) + labelHalfWidth(b.topic.title) + 22
  const padY = a.radius + b.radius + 44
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

function computeBounds(nodes: readonly SettledTopic[], alwaysLabeled: (node: SettledTopic) => boolean): MapBounds {
  const xs = nodes.flatMap(node => {
    const padX = alwaysLabeled(node) ? labelHalfWidth(node.topic.title) : node.radius + 18
    return [node.x - padX, node.x + padX]
  })
  const ys = nodes.flatMap(node => {
    const padBottom = alwaysLabeled(node) ? node.radius + 28 : node.radius + 18
    return [node.y - node.radius - 18, node.y + padBottom]
  })
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  }
}

function buildInteractiveForces(
  sim: Simulation<SettledTopic, TopicLink>,
  links: TopicLink[],
  alwaysLabeled: (node: SettledTopic) => boolean,
): void {
  sim
    .force('center', null)
    .force('labelCollide', null)
    .force(
      'link',
      forceLink<SettledTopic, TopicLink>(links)
        .id(node => node.id)
        .distance(link => {
          const deg = (link.source as SettledTopic).degree + (link.target as SettledTopic).degree
          return link.related ? 210 + deg * 14 : 110 + deg * 12
        })
        .strength(link => (link.related ? 0.05 : 0.42)),
    )
    .force(
      'charge',
      forceManyBody<SettledTopic>().strength(node => -210 - node.degree * 50),
    )
    .force(
      'collide',
      forceCollide<SettledTopic>()
        .radius(node => node.radius + (alwaysLabeled(node) ? 34 : 24))
        .iterations(3),
    )
    .force('x', forceX(0).strength(0.004))
    .force('y', forceY(0).strength(0.004))
    .velocityDecay(0.48)
    .alphaDecay(0.035)
    .alphaMin(0.004)
}

function emptySimulation(): TopicSimulation {
  return {
    topics: [],
    links: [],
    prerequisites: [],
    bounds: { minX: -30, maxX: 30, minY: -30, maxY: 30 },
    extentX: 30,
    extentY: 30,
    startDrag: () => undefined,
    moveDrag: () => undefined,
    endDrag: () => undefined,
    step: () => false,
    stop: () => undefined,
  }
}

export function createTopicSimulation(
  topics: readonly LearnTopic[],
  options: { aspect?: number; saved?: SavedPositions } = {},
): TopicSimulation {
  if (topics.length === 0) return emptySimulation()
  const aspect = Math.min(1.65, Math.max(0.7, options.aspect ?? 1.25))
  const topicIds = new Set(topics.map(topic => topic.id))
  const rawLinks = buildRawLinks(topics, topicIds)
  const links: TopicLink[] = [...new Map(rawLinks.map(link => [JSON.stringify([link.source, link.target].sort()), link])).values()]
  const nodes: SettledTopic[] = topics.map(topic => {
    const degree = links.filter(link => link.source === topic.id || link.target === topic.id).length
    return { id: topic.id, topic, x: 0, y: 0, degree, radius: degree < 3 ? 3 + degree : degree * 4 }
  })
  const alwaysLabeled = (node: SettledTopic) => topics.length <= 15 || node.degree >= 4
  const labeledNodes = nodes.filter(alwaysLabeled)
  const hasAllSaved = Boolean(options.saved && nodes.every(node => options.saved?.has(node.id)))
  seedHierarchicalPositions(nodes, aspect, options.saved)

  const sim = forceSimulation(nodes)
    .force(
      'link',
      forceLink<SettledTopic, TopicLink>(links)
        .id(node => node.id)
        .distance(link => {
          const deg = (link.source as SettledTopic).degree + (link.target as SettledTopic).degree
          return link.related ? 215 + deg * 14 : 115 + deg * 12
        })
        .strength(link => (link.related ? 0.08 : 0.72)),
    )
    .force(
      'charge',
      forceManyBody<SettledTopic>().strength(node => -260 - node.degree * 65),
    )
    .force(
      'collide',
      forceCollide<SettledTopic>()
        .radius(node => node.radius + (alwaysLabeled(node) ? 44 : 32))
        .iterations(4),
    )
    .force('labelCollide', alpha => separateLabeledPairs(labeledNodes, alpha))
    .force('center', forceCenter(0, 0))
    .force('x', forceX(0).strength(0.032 / aspect))
    .force('y', forceY(0).strength(0.032 * aspect))
    .alphaDecay(0.016)
    .stop()

  if (!hasAllSaved) sim.tick(380)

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
  buildInteractiveForces(sim, links, alwaysLabeled)
  sim.alpha(0)

  return {
    topics: nodes,
    links: links as SettledLink[],
    prerequisites,
    bounds,
    extentX: Math.max(30, (bounds.maxX - bounds.minX) / 2),
    extentY: Math.max(30, (bounds.maxY - bounds.minY) / 2),
    startDrag: node => {
      node.fx = node.x
      node.fy = node.y
      node.vx = 0
      node.vy = 0
      sim.velocityDecay(0.42).alphaDecay(0.035).alphaTarget(0.3).alpha(Math.max(sim.alpha(), 0.32))
    },
    moveDrag: (node, pos, reducedMotion) => {
      node.fx = pos.x
      node.fy = pos.y
      node.x = pos.x
      node.y = pos.y
      if (reducedMotion) {
        sim.velocityDecay(0.42).alphaTarget(0).alpha(0.28).tick(8)
        return
      }
      if (sim.alpha() < 0.25) sim.alpha(0.3)
      sim.alphaTarget(0.3)
    },
    endDrag: (node, reducedMotion) => {
      node.fx = null
      node.fy = null
      node.vx = 0
      node.vy = 0
      sim.velocityDecay(0.58).alphaDecay(0.085).alphaTarget(0)
      if (reducedMotion) {
        sim.alpha(0.08).tick(20)
        sim.alpha(0)
        return
      }
      sim.alpha(0.08)
    },
    step: () => {
      if (sim.alpha() < sim.alphaMin()) return false
      sim.tick()
      return sim.alpha() >= sim.alphaMin()
    },
    stop: () => {
      sim.stop()
    },
  }
}
