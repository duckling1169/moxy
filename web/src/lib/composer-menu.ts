import type { ComposerMenu, Mention, MentionRef } from '@contracts/mentions'

export type Trigger = { char: '/' | '@'; start: number; query: string }
export type MenuEntry = { type: 'skill'; name: string; description: string } | { type: 'mention'; mention: Mention }

const MAX_QUERY = 200
const MAX_ENTRIES = 6
const WHITESPACE = /\s/

export function findTrigger(text: string, caret: number): Trigger | null {
  for (let index = caret - 1; index >= 0 && caret - index <= MAX_QUERY + 1; index--) {
    const char = text[index]
    if (char === '\n') return null
    if ((char === '/' || char === '@') && (index === 0 || WHITESPACE.test(text[index - 1] ?? ''))) {
      return { char, start: index, query: text.slice(index + 1, caret) }
    }
  }
  return null
}

export function isAbsoluteQuery(query: string): boolean {
  return /^(?:[a-z]:[\\/]|[\\/])/i.test(query)
}

function normalized(text: string): string {
  return text.toLowerCase().replaceAll('\\', '/')
}

function rank(fields: string[], query: string): number | null {
  const wanted = normalized(query)
  const hits = fields.map(field => normalized(field).indexOf(wanted))
  if (hits.every(hit => hit < 0)) return null
  return hits[0] === 0 ? 0 : 1
}

function ranked<T>(items: T[], fieldsOf: (item: T) => string[], query: string): T[] {
  const scored = items.flatMap(item => {
    const score = rank(fieldsOf(item), query)
    return score === null ? [] : [{ item, score }]
  })
  return scored.sort((a, b) => a.score - b.score).map(({ item }) => item)
}

export function menuEntries(trigger: Trigger | null, menu: ComposerMenu | null): MenuEntry[] {
  if (!trigger || !menu) return []
  const entries: MenuEntry[] =
    trigger.char === '/'
      ? ranked(menu.skills, skill => [skill.name], trigger.query).map(skill => ({ type: 'skill', ...skill }))
      : ranked(menu.mentions, mention => [mention.label, mention.id], trigger.query).map(mention => ({ type: 'mention', mention }))
  return entries.slice(0, MAX_ENTRIES)
}

export function applyEntry({ text, trigger, caret }: { text: string; trigger: Trigger; caret: number }): { text: string; caret: number } {
  const before = text.slice(0, trigger.start)
  const after = text.slice(caret)
  const joined = before.endsWith(' ') && after.startsWith(' ') ? before + after.slice(1) : before + after
  return { text: joined, caret: before.length }
}

export function addMention(chips: Mention[], mention: Mention): Mention[] {
  return chips.some(chip => chip.kind === mention.kind && chip.id === mention.id) ? chips : [...chips, mention]
}

export function serializeMentions(chips: readonly Mention[]): MentionRef[] {
  return chips.reduce<Mention[]>(addMention, []).map(({ kind, id }) => ({ kind, id }))
}
