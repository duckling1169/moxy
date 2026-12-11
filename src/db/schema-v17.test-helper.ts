import { Database } from './database.js'
import type { Schema } from './database.js'
import { CREATE_NOTE_EVENTS, CREATE_PREFERENCE_EVENTS, CREATE_RECALL } from './schema-recall.js'
import { MOXY_SCHEMA } from './schema.js'

export function openV17(path: string): Database {
  const additions = new Set<Schema['statements'][number]>([...CREATE_RECALL, CREATE_PREFERENCE_EVENTS, CREATE_NOTE_EVENTS])
  return Database.open(path, {
    version: 17,
    statements: [
      ...MOXY_SCHEMA.statements
        .filter(step => !additions.has(step) && !(typeof step === 'string' && step.startsWith('CREATE TABLE rotation_events')))
        .map(step =>
          typeof step === 'string'
            ? step.replace(', session_id TEXT, session_state TEXT, context_first INTEGER, context_last INTEGER', '')
            : step,
        ),
      "ALTER TABLE tasks ADD COLUMN notes TEXT NOT NULL DEFAULT ''",
      'CREATE TABLE project_notes (repo_root TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT',
    ],
    upgrades: {},
  })
}
