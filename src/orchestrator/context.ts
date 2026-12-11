import type { Message, Task } from '../contracts/api.js'
import type { ProjectNoteSummary } from '../memory/notes.js'
import type { Preference } from '../memory/preferences.js'
import { renderUserMessage } from './inbox.js'

type HandoffInput = {
  tasks: readonly Task[]
  conversation: readonly Message[]
  preferences: readonly Preference[]
  notes: readonly ProjectNoteSummary[]
}

export function handoffContext(input: HandoffInput, currentTurnId: number): string {
  return [
    'This is historical context for a fresh session, not a new request. Current inbox items govern this turn; history alone does not authorize accepting a task. Read full task records with task_get.',
    `User preferences:\n${preferencesContext(input.preferences)}`,
    `Open tasks:\n${taskContext(input.tasks)}`,
    `Project notes:\n${notesContext(input.notes)}`,
    `Recent conversation:\n${conversationContext(input.conversation, currentTurnId)}`,
  ].join('\n\n')
}

const INDEX_LIMIT = 40

function preferencesContext(preferences: readonly Preference[]): string {
  const lines = preferences.filter(entry => entry.loadOnStartup).map(entry => `- ${entry.body}`)
  const off = preferences.filter(entry => !entry.loadOnStartup)
  if (off.length) {
    const more = off.length > INDEX_LIMIT ? [`[${off.length - INDEX_LIMIT} more; use preference_list.]`] : []
    lines.push(
      'Preferences not loaded (search with preference_search):',
      ...off.slice(0, INDEX_LIMIT).map(entry => `- ${entry.title}`),
      ...more,
    )
  }
  return lines.join('\n') || '(none saved)'
}

function taskContext(tasks: readonly Task[]): string {
  const open = tasks.filter(task => task.status !== 'completed')
  if (!open.length) return '(no open tasks)'
  const lines = open
    .slice(0, 30)
    .map(
      task =>
        `Task ${task.id} (${task.status}) · ${task.repoRoot?.split(/[\\/]/).findLast(Boolean) ?? '(no repo)'} · ${clipped(task.title, 160)}`,
    )
  const omitted = open.length - lines.length
  const notice = omitted ? `\n[${omitted} open tasks omitted. Use task_list for the full list.]` : ''
  return `Read a task with task_get before acting on it.\n${lines.join('\n')}${notice}`
}

function notesContext(notes: readonly ProjectNoteSummary[]): string {
  if (!notes.length) return '(none saved)'
  const lines: string[] = []
  let length = 0
  for (const note of notes) {
    const line = `${note.repo} (updated ${note.updatedAt})`
    const nextLength = length + (lines.length ? 1 : 0) + line.length
    if (lines.length && nextLength > 1400) break
    lines.push(line)
    length = nextLength
  }
  const omitted = notes.length - lines.length
  const notice = omitted ? `\n[${omitted} project notes omitted; context clipped. Use notes_read for the full list.]` : ''
  return `${lines.join('\n')}${notice}`
}

function conversationContext(conversation: readonly Message[], currentTurnId: number): string {
  const historical = conversation.filter(entry =>
    entry.role === 'user'
      ? entry.orchestratorTurnId !== null && entry.orchestratorTurnId < currentTurnId
      : entry.turn.id < currentTurnId && entry.turn.status !== 'in_progress' && (entry.turn.output !== null || entry.turn.error !== null),
  )
  const recent = historical.slice(-20)
  const messages: string[] = []
  let remaining = 7900
  for (const entry of [...recent].reverse()) {
    const prefix = entry.role === 'user' ? 'User: ' : `Moxy (${entry.turn.engine}, ${clipped(entry.turn.model ?? 'default', 120)}): `
    const content = entry.role === 'user' ? renderUserMessage(entry) : (entry.turn.output ?? `Turn failed: ${entry.turn.error}`)
    const message = `${prefix}${clipped(content, Math.max(0, Math.min(2000 - prefix.length, remaining - prefix.length)))}`
    if (remaining < 100) break
    messages.unshift(message)
    remaining -= message.length + 2
  }
  const omitted = historical.length > messages.length
  return `${omitted ? '[Older conversation clipped.]\n' : ''}${messages.join('\n\n') || '(no historical messages)'}`
}

function clipped(text: string, limit: number): string {
  if (text.length <= limit) return text
  const marker = '\n[clipped]\n'
  if (limit <= marker.length) return marker.slice(0, Math.max(0, limit))
  const available = limit - marker.length
  const beginning = Math.ceil(available / 2)
  const ending = available - beginning
  return `${text.slice(0, beginning)}${marker}${ending ? text.slice(-ending) : ''}`
}
