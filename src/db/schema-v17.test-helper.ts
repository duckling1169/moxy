import { Database } from './database.js'
import type { Schema } from './database.js'
import { CREATE_RECALL } from './schema-recall.js'
import { MOXY_SCHEMA } from './schema.js'

export function openV17(path: string): Database {
  const additions = new Set<Schema['statements'][number]>(CREATE_RECALL)
  return Database.open(path, {
    version: 17,
    statements: [
      ...MOXY_SCHEMA.statements.filter(step => !additions.has(step)),
      "ALTER TABLE tasks ADD COLUMN notes TEXT NOT NULL DEFAULT ''",
      'CREATE TABLE project_notes (repo_root TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT',
    ],
    upgrades: {},
  })
}
