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
        `Task ${task.id} (${task.status}) · ${task.repoRoot?.split(/[\\/]/).findLast(Boolean) ?? '(no repo)'} · ${clipEnd(task.title, 160)}`,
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

const RECENT_USER_MESSAGES = 6
const USER_MESSAGE_LIMIT = 2000
const REPLY_PREVIEW_LIMIT = 300

function conversationContext(conversation: readonly Message[], currentTurnId: number): string {
  const historical = conversation.filter(entry =>
    entry.role === 'user'
      ? entry.orchestratorTurnId !== null && entry.orchestratorTurnId < currentTurnId
      : entry.turn.id < currentTurnId && entry.turn.status !== 'in_progress' && (entry.turn.output !== null || entry.turn.error !== null),
  )
  const userIndexes = historical.flatMap((entry, index) => (entry.role === 'user' ? [index] : []))
  const start = userIndexes.length > RECENT_USER_MESSAGES ? (userIndexes.at(-RECENT_USER_MESSAGES) ?? 0) : 0
  const messages = historical.slice(start).map(entry => {
    if (entry.role === 'user') return `User: ${clipEnd(renderUserMessage(entry), USER_MESSAGE_LIMIT)}`
    const reply = entry.turn.output ?? `Turn failed: ${entry.turn.error}`
    return `Moxy (${entry.turn.engine}, ${clipEnd(entry.turn.model ?? 'default', 120)}): ${clipEnd(reply, REPLY_PREVIEW_LIMIT)}`
  })
  const notice = start > 0 ? '[Older conversation clipped.] Use history_search to find it.\n' : ''
  return `${notice}${messages.join('\n\n') || '(no historical messages)'}`
}

function clipEnd(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}\n[clipped]`
}
