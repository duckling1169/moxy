import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force'

import type { Topic } from '../components/learn-preview-data'

export type TopicNode = SimulationNodeDatum & { id: string; topic: Topic; degree: number; radius: number; x: number; y: number }
type Link = SimulationLinkDatum<TopicNode> & { related: boolean }
type SettledLink = { source: TopicNode; target: TopicNode; related: boolean }

export function settleTopics(topics: Topic[]) {
  const rawLinks = topics.flatMap(topic => [
    ...topic.parents.map(source => ({ source, target: topic.id, related: false })),
    ...topic.related.map(target => ({ source: topic.id, target, related: true })),
  ])
  const links: Link[] = [...new Map(rawLinks.map(link => [JSON.stringify([link.source, link.target].sort()), link])).values()]
  const nodes: TopicNode[] = topics.map(topic => {
    const degree = links.filter(link => link.source === topic.id || link.target === topic.id).length
    return { id: topic.id, topic, x: NaN, y: NaN, degree, radius: degree < 3 ? 3 + degree : degree * 4 }
  })
  forceSimulation(nodes)
    .force(
      'link',
      forceLink<TopicNode, Link>(links)
        .id(node => node.id)
        .distance(link => 180 + ((link.source as TopicNode).degree + (link.target as TopicNode).degree) * 22)
        .strength(link => (link.related ? 0.2 : 0.3)),
    )
    .force(
      'charge',
      forceManyBody<TopicNode>().strength(node => -180 * (node.degree + 1) ** 1.4),
    )
    .force(
      'collide',
      forceCollide<TopicNode>()
        .radius(node => node.radius + (node.degree >= 4 ? Math.hypot(node.topic.title.length * 7, 30) / 2 + 35 : 48))
        .iterations(3),
    )
    .force('center', forceCenter(0, 0))
    .force('x', forceX(0).strength(0.015))
    .force('y', forceY(0).strength(0.015))
    .alphaDecay(0.012)
    .stop()
    .tick(700)
  return {
    nodes,
    links: links as SettledLink[],
    extentX: Math.max(...nodes.map(node => Math.abs(node.x) + node.radius + 30)),
    extentY: Math.max(...nodes.map(node => Math.abs(node.y) + node.radius + 30)),
  }
}
