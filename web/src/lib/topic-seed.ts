import type { LearnTopic } from '@contracts/learn'
import type { SettledTopic } from './topic-layout'

export type RawLink = { source: string; target: string; related: boolean }
export type SavedPositions = ReadonlyMap<string, { x: number; y: number }>

export function buildRawLinks(topics: readonly LearnTopic[], topicIds: ReadonlySet<string>): RawLink[] {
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

function buildChildrenMap(topics: readonly LearnTopic[], topicIds: ReadonlySet<string>): Map<string, string[]> {
  const children = new Map<string, string[]>()
  const addChild = (parentId: string, childId: string) => {
    if (parentId === childId || !topicIds.has(parentId) || !topicIds.has(childId)) return
    const list = children.get(parentId) ?? []
    if (!list.includes(childId)) list.push(childId)
    children.set(parentId, list)
  }
  for (const topic of topics) {
    for (const parentId of topic.parents) addChild(parentId, topic.id)
    for (const subId of topic.subtopics) addChild(topic.id, subId)
  }
  return children
}

function subtreeSize(id: string, children: ReadonlyMap<string, string[]>, seen: Set<string>): number {
  if (seen.has(id)) return 0
  seen.add(id)
  let total = 1
  for (const childId of children.get(id) ?? []) total += subtreeSize(childId, children, seen)
  return total
}

function placeSubtree(
  parent: SettledTopic,
  sector: { angle: number; span: number; depth: number },
  ctx: {
    byId: ReadonlyMap<string, SettledTopic>
    children: ReadonlyMap<string, string[]>
    placed: Set<string>
  },
): void {
  const kids = (ctx.children.get(parent.id) ?? []).filter(id => !ctx.placed.has(id))
  if (kids.length === 0) return
  const step = sector.span / Math.max(1, kids.length)
  const start = sector.angle - sector.span / 2 + step / 2
  const radius = Math.max(95, 145 - sector.depth * 18)
  for (const [index, childId] of kids.entries()) {
    const child = ctx.byId.get(childId)
    if (!child) continue
    ctx.placed.add(childId)
    const angle = start + index * step
    child.x = parent.x + Math.cos(angle) * radius
    child.y = parent.y + Math.sin(angle) * radius
    placeSubtree(child, { angle, span: Math.min(Math.PI * 1.1, step * 1.4), depth: sector.depth + 1 }, ctx)
  }
}

export function seedHierarchicalPositions(nodes: readonly SettledTopic[], aspect: number, saved?: SavedPositions): void {
  const topicIds = new Set(nodes.map(node => node.id))
  const byId = new Map(nodes.map(node => [node.id, node]))
  const children = buildChildrenMap(
    nodes.map(node => node.topic),
    topicIds,
  )
  const roots = nodes.filter(node => !node.topic.parents.some(parentId => topicIds.has(parentId)))
  const orderedRoots = (roots.length > 0 ? roots : nodes).slice().sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id))
  const weights = orderedRoots.map(root => subtreeSize(root.id, children, new Set()))
  const totalWeight = Math.max(
    1,
    weights.reduce((sum, w) => sum + w, 0),
  )
  const clampedAspect = Math.min(1.8, Math.max(0.65, aspect))
  const baseRadius = orderedRoots.length <= 1 ? 0 : Math.max(160, Math.sqrt(nodes.length) * 58)
  const rx = baseRadius * Math.sqrt(clampedAspect)
  const ry = baseRadius / Math.sqrt(clampedAspect)
  const placed = new Set<string>()
  let cursor = -Math.PI / 2

  for (const [index, root] of orderedRoots.entries()) {
    const share = ((weights[index] ?? 1) / totalWeight) * Math.PI * 2
    const angle = cursor + share / 2
    cursor += share
    placed.add(root.id)
    root.x = orderedRoots.length === 1 ? 0 : Math.cos(angle) * rx
    root.y = orderedRoots.length === 1 ? 0 : Math.sin(angle) * ry
    const span = orderedRoots.length === 1 ? Math.PI * 2 : Math.max(Math.PI * 0.45, Math.min(Math.PI * 1.35, share * 1.35))
    placeSubtree(root, { angle, span, depth: 0 }, { byId, children, placed })
  }

  for (const [index, node] of nodes.entries()) {
    if (!placed.has(node.id)) {
      const angle = (index / Math.max(1, nodes.length)) * Math.PI * 2
      node.x = Math.cos(angle) * rx * 0.85
      node.y = Math.sin(angle) * ry * 0.85
    }
    const existing = saved?.get(node.id)
    if (existing) {
      node.x = existing.x
      node.y = existing.y
    }
  }
}
