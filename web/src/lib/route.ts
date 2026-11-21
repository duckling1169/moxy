export type Route =
  | { kind: 'moxy' }
  | { kind: 'learn' }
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

export function parseRoute(
  location: Pick<Location, 'hash' | 'search'>,
  defaultKind: 'moxy' | 'learn' = 'moxy',
  learnEnabled = true,
): Route {
  const path = location.hash.replace(/^#\/?/, '')
  const segments = path ? path.split('/') : []
  if (segments.length === 1) {
    if (segments[0] === 'moxy') return { kind: 'moxy' }
    if (segments[0] === 'learn' && learnEnabled) return { kind: 'learn' }
    if (segments[0] === 'quota') return { kind: 'quota' }
    if (segments[0] === 'settings') return { kind: 'settings' }
  }
  if (segments.length === 2) {
    const id = decodeId(segments[1] ?? '')
    if (id && segments[0] === 'tasks') return { kind: 'task', id }
    if (id && segments[0] === 'workers') return { kind: 'worker', id }
  }
  const task = new URLSearchParams(location.search).get('task')
  if (task && ID.test(task)) return { kind: 'task', id: task }
  return { kind: defaultKind }
}

export function formatRoute(route: Route): string {
  switch (route.kind) {
    case 'moxy':
      return '#/moxy'
    case 'learn':
      return '#/learn'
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
  return true
}
