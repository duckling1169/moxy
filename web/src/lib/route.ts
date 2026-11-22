export type Route =
  | { kind: 'moxy' }
  | { kind: 'tasks' }
  | { kind: 'learn'; topicId?: string }
  | { kind: 'task'; id: string }
  | { kind: 'worker'; id: string }
  | { kind: 'quota' }
  | { kind: 'settings' }

const ID = /^[\w-]{1,128}$/

function decodeId(raw: string): string | null {
  try {
    const value = decodeURIComponent(raw)
    return ID.test(value) ? value : null
  } catch {
    return null
  }
}

function parseHashRoute(segments: readonly string[]): Route | null {
  if (segments.length === 1) {
    const [segment] = segments
    if (segment === 'moxy' || segment === 'tasks' || segment === 'learn' || segment === 'quota' || segment === 'settings') {
      return { kind: segment }
    }
    return null
  }
  if (segments.length === 2) {
    const id = decodeId(segments[1] ?? '')
    if (!id) return null
    if (segments[0] === 'tasks') return { kind: 'task', id }
    if (segments[0] === 'workers') return { kind: 'worker', id }
    if (segments[0] === 'learn') return { kind: 'learn', topicId: id }
  }
  return null
}

export function parseRoute(location: Pick<Location, 'hash' | 'search'>, defaultKind: 'moxy' | 'learn' = 'moxy'): Route {
  const path = location.hash.replace(/^#\/?/, '')
  const hashRoute = parseHashRoute(path ? path.split('/') : [])
  if (hashRoute) return hashRoute
  const task = new URLSearchParams(location.search).get('task')
  if (task && ID.test(task)) return { kind: 'task', id: task }
  return { kind: defaultKind }
}

export function formatRoute(route: Route): string {
  switch (route.kind) {
    case 'moxy':
      return '#/moxy'
    case 'tasks':
      return '#/tasks'
    case 'learn':
      return route.topicId ? `#/learn/${encodeURIComponent(route.topicId)}` : '#/learn'
    case 'task':
      return `#/tasks/${encodeURIComponent(route.id)}`
    case 'worker':
      return `#/workers/${encodeURIComponent(route.id)}`
    case 'quota':
      return '#/quota'
    case 'settings':
      return '#/settings'
  }
}

export function sameRoute(a: Route, b: Route): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'task' && b.kind === 'task') return a.id === b.id
  if (a.kind === 'worker' && b.kind === 'worker') return a.id === b.id
  if (a.kind === 'learn' && b.kind === 'learn') return (a.topicId ?? null) === (b.topicId ?? null)
  return true
}
