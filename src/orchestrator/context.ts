import type { Message, Task } from '../contracts/api.js'
import type { ProjectNoteSummary } from '../recall/notes.js'
import type { Preference } from '../recall/preferences.js'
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

function taskNotes(task: Task): string {
  const reason = task.status === 'on_hold' && task.statusReason ? ` · on hold: ${clipEnd(task.statusReason, 160)}` : ''
  const waiting = task.waitingOn ? ` · waiting on: ${clipEnd(task.waitingOn, 160)}` : ''
  return reason + waiting
}

function taskContext(tasks: readonly Task[]): string {
  const open = tasks.filter(task => task.status === 'in_progress' || task.status === 'on_hold')
  if (!open.length) return '(no open tasks)'
  const lines = open
    .slice(0, 30)
    .map(
      task =>
        `Task ${task.id} (${task.status}) · ${task.repoRoot?.split(/[\\/]/).findLast(Boolean) ?? '(no repo)'} · ${clipEnd(task.title, 160)}${taskNotes(task)}`,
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

const RECENT_MESSAGES_PER_ROLE = 10
const MESSAGE_LIMIT = 1000

function conversationContext(conversation: readonly Message[], currentTurnId: number): string {
  const historical = conversation.filter(entry =>
    entry.role === 'user'
      ? entry.orchestratorTurnId !== null && entry.orchestratorTurnId < currentTurnId
      : entry.turn.id < currentTurnId && entry.turn.status !== 'in_progress' && (entry.turn.output !== null || entry.turn.error !== null),
  )
  const users = historical.filter(entry => entry.role === 'user')
  const replies = historical.filter(entry => entry.role !== 'user')
  const window = new Set([...users.slice(-RECENT_MESSAGES_PER_ROLE), ...replies.slice(-RECENT_MESSAGES_PER_ROLE)])
  const messages = historical
    .filter(entry => window.has(entry))
    .map(entry => {
      if (entry.role === 'user') return `User: ${clipMessage(renderUserMessage(entry), `user:${entry.inboxId}`)}`
      const reply = entry.turn.output ?? `Turn failed: ${entry.turn.error}`
      return `Moxy (${entry.turn.engine}, ${clipEnd(entry.turn.model ?? 'default', 120)}): ${clipMessage(reply, `orchestrator:${entry.turn.id}`)}`
    })
  const clipped = users.length > RECENT_MESSAGES_PER_ROLE || replies.length > RECENT_MESSAGES_PER_ROLE
  const notice = clipped ? '[Older conversation clipped.] Use history_search to find it.\n' : ''
  return `${notice}${messages.join('\n\n') || '(no historical messages)'}`
}

function clipMessage(text: string, ref: string): string {
  if (text.length <= MESSAGE_LIMIT) return text
  const count = (value: number) => value.toLocaleString('en-US')
  return `${text.slice(0, MESSAGE_LIMIT)}\n[clipped ${count(MESSAGE_LIMIT)} of ${count(text.length)} chars: history_read ${ref}]`
}

function clipEnd(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}\n[clipped]`
}
