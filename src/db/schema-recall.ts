import type { DatabaseSync } from 'node:sqlite'

const CREATE_PROJECTS = `CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  retired_at TEXT
) STRICT`

const CREATE_NOTES = `CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  source_kind TEXT,
  source_ref TEXT
) STRICT`

const CREATE_NOTE_VERSIONS = `CREATE TABLE note_versions (
  note_id INTEGER NOT NULL REFERENCES notes (id),
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  at TEXT NOT NULL,
  deleted_at TEXT,
  links TEXT NOT NULL CHECK (json_valid(links)),
  PRIMARY KEY (note_id, revision)
) STRICT`

const CREATE_PREFERENCE_VERSIONS = `CREATE TABLE preference_versions (
  preference_id INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  load_on_startup INTEGER NOT NULL CHECK (load_on_startup IN (0, 1)),
  created_at TEXT NOT NULL,
  at TEXT NOT NULL,
  removed INTEGER NOT NULL CHECK (removed IN (0, 1)),
  PRIMARY KEY (preference_id, revision)
) STRICT`

function eventTable(table: string, itemColumn: string): string {
  return `CREATE TABLE ${table} (
  id INTEGER PRIMARY KEY,
  action TEXT NOT NULL CHECK (action IN ('added', 'updated', 'deleted', 'restored')),
  ${itemColumn} INTEGER NOT NULL,
  name TEXT NOT NULL,
  revision INTEGER NOT NULL,
  at TEXT NOT NULL,
  task_id TEXT,
  orchestrator_turn_id INTEGER
) STRICT`
}

export const CREATE_PREFERENCE_EVENTS = eventTable('preference_events', 'preference_id')
export const CREATE_NOTE_EVENTS = eventTable('note_events', 'note_id')

export const UPGRADE_EVENTS = [CREATE_PREFERENCE_EVENTS, CREATE_NOTE_EVENTS]

function linkTable(name: string, owner: string, target: string): string {
  return `CREATE TABLE ${name} (${owner}, ${target}, PRIMARY KEY (${owner.split(' ')[0]}, ${target.split(' ')[0]})) STRICT`
}

const NOTE = 'note_id INTEGER NOT NULL REFERENCES notes (id)'
const PROJECT = 'project_id INTEGER NOT NULL REFERENCES projects (id)'
const TASK = 'task_id TEXT NOT NULL REFERENCES tasks (id)'
const REPO = 'repo_root TEXT NOT NULL'

function verifyMigratedNotes(connection: DatabaseSync): void {
  const mismatch = connection
    .prepare(
      `WITH sources(kind, ref, body) AS (
       SELECT 'task', id, notes FROM tasks WHERE notes <> ''
       UNION ALL SELECT 'repository', repo_root, body FROM project_notes WHERE body <> ''
     )
     SELECT 1 FROM sources LEFT JOIN notes n ON n.source_kind = sources.kind AND n.source_ref = sources.ref
     LEFT JOIN note_versions v ON v.note_id = n.id AND v.revision = 1
     WHERE n.body IS NOT sources.body OR v.body IS NOT sources.body
     LIMIT 1`,
    )
    .get()
  if (mismatch) throw new Error('existing note text did not migrate intact')
}

export const CREATE_RECALL = [
  CREATE_PROJECTS,
  CREATE_NOTES,
  CREATE_NOTE_VERSIONS,
  CREATE_PREFERENCE_VERSIONS,
  linkTable('note_task_links', NOTE, TASK),
  linkTable('note_project_links', NOTE, PROJECT),
  linkTable('note_repo_links', NOTE, REPO),
  linkTable('project_task_links', PROJECT, TASK),
  linkTable('project_repo_links', PROJECT, REPO),
  linkTable('task_repo_links', TASK, REPO),
]

export const UPGRADE_RECALL = [
  ...CREATE_RECALL,
  `INSERT INTO notes (title, body, revision, created_at, updated_at, source_kind, source_ref)
   SELECT substr(title, 1, 80), notes, 1, created_at, updated_at, 'task', id FROM tasks WHERE notes <> '' ORDER BY id`,
  `INSERT INTO notes (title, body, revision, created_at, updated_at, source_kind, source_ref)
   SELECT substr(repo_root, 1, 80), body, 1, updated_at, updated_at, 'repository', repo_root FROM project_notes WHERE body <> '' ORDER BY repo_root`,
  `INSERT INTO note_task_links SELECT id, source_ref FROM notes WHERE source_kind = 'task'`,
  `INSERT INTO note_repo_links SELECT notes.id, tasks.repo_root FROM notes JOIN tasks ON tasks.id = notes.source_ref
   WHERE source_kind = 'task' AND tasks.repo_root IS NOT NULL`,
  `INSERT INTO note_repo_links SELECT id, source_ref FROM notes WHERE source_kind = 'repository'`,
  `INSERT INTO note_versions
   SELECT id, revision, title, body, updated_at, deleted_at,
     json_object(
       'taskIds', (SELECT json_group_array(task_id) FROM note_task_links WHERE note_id = notes.id),
       'projectIds', json_array(),
       'repos', (SELECT json_group_array(repo_root) FROM note_repo_links WHERE note_id = notes.id))
   FROM notes`,
  `INSERT INTO preference_versions SELECT id, 1, title, body, load_on_startup, created_at, updated_at, 0 FROM preferences`,
  verifyMigratedNotes,
  'ALTER TABLE tasks DROP COLUMN notes',
  'DROP TABLE project_notes',
]
