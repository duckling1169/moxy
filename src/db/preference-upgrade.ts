import type { DatabaseSync } from 'node:sqlite'

const CREATE_PREFERENCES = `CREATE TABLE preferences (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
      load_on_startup INTEGER NOT NULL DEFAULT 0 CHECK (load_on_startup IN (0, 1)),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT`

const CREATE_MEMORY = `CREATE TABLE memory (id INTEGER PRIMARY KEY CHECK (id = 1), instructions TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL) STRICT`

const TITLE_WORDS = 8
const TITLE_LIMIT = 80

export type PreferenceEntry = { title: string; body: string }

export function splitPreferences(blob: string): PreferenceEntry[] {
  const groups: string[][] = []
  for (const line of blob.split(/\r?\n/)) {
    if (/^[-*•]\s+/.test(line)) groups.push([line.replace(/^[-*•]\s+/, '')])
    else if (groups.length) groups[groups.length - 1]?.push(line)
    else if (line.trim()) groups.push([line])
  }
  return groups
    .map(lines => lines.join('\n').trim())
    .filter(body => body)
    .map(body => ({ title: titleOf(body), body }))
}

function titleOf(body: string): string {
  const firstLine = body.split('\n')[0] ?? body
  const bold = /^\*\*(.+?)\*\*/.exec(firstLine)
  const label = bold?.[1] ?? /^([^:(]+)[:(]/.exec(firstLine)?.[1]
  const cleaned = (label ?? '').replace(/[\s:]+$/, '').trim()
  const title = cleaned || firstLine.split(/\s+/).slice(0, TITLE_WORDS).join(' ')
  return title.length > TITLE_LIMIT ? `${title.slice(0, TITLE_LIMIT - 1)}…` : title
}

export function upgradePreferences(connection: DatabaseSync): void {
  connection.exec(CREATE_PREFERENCES)
  const row = connection.prepare('SELECT preferences, updated_at FROM memory WHERE id = 1').get()
  const insert = connection.prepare('INSERT INTO preferences (title, body, load_on_startup, created_at, updated_at) VALUES (?, ?, 0, ?, ?)')
  const at = String(row?.updated_at ?? new Date().toISOString())
  for (const entry of splitPreferences(String(row?.preferences ?? ''))) insert.run(entry.title, entry.body, at, at)
  connection.exec('ALTER TABLE memory RENAME TO memory_v13')
  connection.exec(CREATE_MEMORY)
  connection.exec('INSERT INTO memory (id, instructions, updated_at) SELECT id, instructions, updated_at FROM memory_v13')
  connection.exec('DROP TABLE memory_v13')
}

const LABEL_LIMIT = 40
const INSTRUCTION_TITLE_WORDS = 6

function instructionTitle(paragraph: string): string {
  const label = /^([^:\n]+):/.exec(paragraph)?.[1]?.trim()
  if (label && label.length <= LABEL_LIMIT) return label
  return paragraph.split(/\s+/).slice(0, INSTRUCTION_TITLE_WORDS).join(' ').slice(0, TITLE_LIMIT)
}

export function upgradeInstructions(connection: DatabaseSync): void {
  const row = connection.prepare('SELECT instructions, updated_at FROM memory WHERE id = 1').get()
  const insert = connection.prepare('INSERT INTO preferences (title, body, load_on_startup, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
  const at = String(row?.updated_at ?? new Date().toISOString())
  const paragraphs = String(row?.instructions ?? '')
    .split(/\r?\n[^\S\r\n]*\r?\n/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
  for (const paragraph of paragraphs) insert.run(instructionTitle(paragraph), paragraph, at, at)
  connection.exec('DROP TABLE memory')
}
