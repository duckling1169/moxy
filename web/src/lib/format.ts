const resetDay = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export function resetDateTime(iso: string | null): string | null {
  const timestamp = iso ? Date.parse(iso) : NaN
  return timestamp >= Date.UTC(2000, 0, 1) ? resetDay.format(timestamp) : null
}

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const start = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function clockTime(iso: string): string {
  const date = new Date(iso)
  return date.toDateString() === new Date().toDateString() ? time.format(date) : day.format(date)
}

export function startTime(iso: string): string {
  return start.format(new Date(iso))
}

export function shortClockTime(iso: string): string {
  const date = new Date(iso)
  return date.toDateString() === new Date().toDateString() ? time.format(date) : shortDay.format(date)
}

export function elapsed(fromIso: string, toIso: string | null): string {
  const seconds = Math.max(0, Math.round(((toIso ? Date.parse(toIso) : Date.now()) - Date.parse(fromIso)) / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

export function relativeTime(iso: string, nowMs = Date.now()): string {
  const elapsedMs = Math.max(0, nowMs - Date.parse(iso))
  const minutes = Math.floor(elapsedMs / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}

const BRANCH_TAIL_MIN = 5
const BRANCH_TAIL_MAX = 16
const BRANCH_TAIL_FALLBACK = 10

export function branchParts(branch: string): { head: string; tail: string } {
  if (branch.length <= BRANCH_TAIL_MAX) return { head: '', tail: branch }
  for (let index = branch.length - BRANCH_TAIL_MIN; index >= branch.length - BRANCH_TAIL_MAX; index--) {
    const ch = branch[index]
    if (ch === '-' || ch === '/') return { head: branch.slice(0, index), tail: branch.slice(index) }
  }
  const cut = branch.length - BRANCH_TAIL_FALLBACK
  return { head: branch.slice(0, cut), tail: branch.slice(cut) }
}
