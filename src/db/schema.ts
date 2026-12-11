import type { Schema } from './database.js'
import {
  CREATE_LEARN_EDGES,
  CREATE_LEARN_EDGES_TARGET,
  CREATE_LEARN_OBJECTIVES,
  CREATE_LEARN_OBJECTIVE_EVENTS,
  CREATE_LEARN_OBJECTIVE_EVENTS_TOPIC,
  CREATE_LEARN_SESSIONS,
  CREATE_LEARN_TOPICS,
  CREATE_LEARN_TURNS,
  CREATE_LEARN_TURNS_IN_PROGRESS,
  CREATE_LEARN_TURNS_TOPIC,
  SEED_LEARN_AREAS,
} from './schema-learn.js'
import { CREATE_NOTE_EVENTS, CREATE_PREFERENCE_EVENTS, CREATE_RECALL, UPGRADE_EVENTS, UPGRADE_RECALL } from './schema-recall.js'

const CREATE_TASKS_V16 = `CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      repo_root TEXT,
      plan TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      testing TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'on_hold', 'completed', 'dropped')),
      revision TEXT,
      how_to_try TEXT,
      status_reason TEXT,
      replaced_by TEXT,
      waiting_on TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT`

const CREATE_TASKS = CREATE_TASKS_V16.replace("      notes TEXT NOT NULL DEFAULT '',\n", '')

const CREATE_WORKERS = `CREATE TABLE workers (
      id TEXT PRIMARY KEY,
      task_id TEXT REFERENCES tasks (id),
      title TEXT NOT NULL,
      engine TEXT NOT NULL,
      model TEXT,
      effort TEXT,
      folder TEXT NOT NULL,
      cwd TEXT NOT NULL,
      repo_root TEXT,
      branch TEXT,
      base TEXT,
      base_commit TEXT,
      native_session_id TEXT,
      created_at TEXT NOT NULL,
      why TEXT NOT NULL DEFAULT ''
    ) STRICT`

const CREATE_WORKER_TURNS = `CREATE TABLE worker_turns (
      worker_id TEXT NOT NULL REFERENCES workers (id),
      number INTEGER NOT NULL,
      model TEXT,
      effort TEXT,
      input TEXT NOT NULL,
      sender TEXT NOT NULL DEFAULT 'moxy' CHECK (sender IN ('moxy', 'user')),
      output TEXT,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      error TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT, diagnostics_json TEXT NOT NULL DEFAULT '{"stopReason":null,"toolStepCount":0,"toolSteps":[],"warnings":[]}' CHECK (json_valid(diagnostics_json)),
      PRIMARY KEY (worker_id, number)
    ) STRICT`

const CREATE_WORKER_TURNS_IN_PROGRESS = `CREATE INDEX worker_turns_in_progress ON worker_turns (status) WHERE status = 'in_progress'`

const CREATE_MERGES = `CREATE TABLE merges (
      id INTEGER PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks (id),
      worker_id TEXT NOT NULL REFERENCES workers (id),
      repo_root TEXT NOT NULL,
      branch TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      revision TEXT,
      error TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT
    ) STRICT`

const CREATE_ORCHESTRATOR = `CREATE TABLE orchestrator (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      engine TEXT NOT NULL,
      model TEXT,
      effort TEXT,
      native_session_id TEXT,
      session_epoch INTEGER NOT NULL DEFAULT 0,
      session_chars INTEGER NOT NULL DEFAULT 0,
      session_turns INTEGER NOT NULL DEFAULT 0,
      context_used INTEGER,
      context_limit INTEGER
    , baseline_tokens INTEGER, context_tokens INTEGER) STRICT`

const CREATE_ORCHESTRATOR_TURNS = `CREATE TABLE orchestrator_turns (
      id INTEGER PRIMARY KEY,
      engine TEXT NOT NULL,
      model TEXT,
      effort TEXT,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      output TEXT,
      error TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      retried_at TEXT,
      session_epoch INTEGER NOT NULL DEFAULT 0,
      recovery TEXT
    , summary TEXT, collapsed INTEGER NOT NULL DEFAULT 0, attachments_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(attachments_json)), progress_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(progress_json)), suggestion TEXT) STRICT`

const CREATE_INBOX = `CREATE TABLE inbox (
      id INTEGER PRIMARY KEY,
      source TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('user_message', 'worker_turn_ended', 'follow_up')),
      body TEXT NOT NULL,
      received_at TEXT NOT NULL,
      orchestrator_turn_id INTEGER REFERENCES orchestrator_turns (id),
      interrupted_deliveries INTEGER NOT NULL DEFAULT 0
    ) STRICT`

const CREATE_INBOX_PENDING = `CREATE INDEX inbox_pending ON inbox (id) WHERE orchestrator_turn_id IS NULL`

const CREATE_FOLLOW_UPS = `CREATE TABLE follow_ups (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL UNIQUE,
      prompt TEXT NOT NULL,
      due_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'cancelled')),
      created_at TEXT NOT NULL,
      ended_at TEXT
    ) STRICT`

const CREATE_FOLLOW_UPS_DUE = `CREATE INDEX follow_ups_due ON follow_ups (due_at) WHERE status = 'pending'`

const CREATE_PREFERENCES = `CREATE TABLE preferences (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
      load_on_startup INTEGER NOT NULL DEFAULT 0 CHECK (load_on_startup IN (0, 1)),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT`

const CREATE_TURN_USAGE = `CREATE TABLE turn_usage (
      role TEXT NOT NULL CHECK (role IN ('orchestrator', 'worker')),
      worker_id TEXT NOT NULL DEFAULT '', turn INTEGER NOT NULL,
      engine TEXT NOT NULL, model TEXT, effort TEXT, started_at TEXT NOT NULL, ended_at TEXT NOT NULL,
      calls INTEGER, input_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, output_tokens INTEGER,
      context_used INTEGER, context_size INTEGER, session_id TEXT, session_state TEXT, context_first INTEGER, context_last INTEGER,
      PRIMARY KEY (role, worker_id, turn)
    ) STRICT`

const CREATE_TURN_USAGE_STARTED = `CREATE INDEX turn_usage_started ON turn_usage (started_at)`

const CREATE_ROTATION_EVENTS = `CREATE TABLE rotation_events (
      id INTEGER PRIMARY KEY, occurred_at TEXT NOT NULL, role TEXT NOT NULL, engine TEXT NOT NULL,
      session_id TEXT, next_session_id TEXT, reason TEXT NOT NULL, context_used REAL, context_unit TEXT, context_tokens INTEGER, threshold REAL
    ) STRICT`

const UPGRADE_CONTEXT_AUDIT = [
  'ALTER TABLE turn_usage ADD COLUMN session_id TEXT',
  'ALTER TABLE turn_usage ADD COLUMN session_state TEXT',
  'ALTER TABLE turn_usage ADD COLUMN context_first INTEGER',
  'ALTER TABLE turn_usage ADD COLUMN context_last INTEGER',
  CREATE_ROTATION_EVENTS,
]

const UPGRADE_TASK_STATES = [
  'ALTER TABLE tasks RENAME TO tasks_v15',
  CREATE_TASKS_V16,
  `INSERT INTO tasks (id, title, repo_root, plan, notes, testing, status, revision, how_to_try, status_reason, replaced_by, waiting_on, created_at, updated_at)
   SELECT id, title, repo_root, plan, notes, testing,
     status,
     revision, how_to_try,
     NULL, NULL, NULL, created_at, updated_at
   FROM tasks_v15`,
  'DROP TABLE tasks_v15',
]

const UPGRADE_WORKER_WHY = [`ALTER TABLE workers ADD COLUMN why TEXT NOT NULL DEFAULT ''`]

export const MOXY_SCHEMA: Schema = {
  version: 20,
  statements: [
    CREATE_TASKS,
    CREATE_WORKERS,
    CREATE_WORKER_TURNS,
    CREATE_MERGES,
    CREATE_WORKER_TURNS_IN_PROGRESS,
    CREATE_ORCHESTRATOR,
    `INSERT INTO orchestrator (id, engine) VALUES (1, 'claude')`,
    CREATE_ORCHESTRATOR_TURNS,
    CREATE_INBOX,
    CREATE_INBOX_PENDING,
    CREATE_FOLLOW_UPS,
    CREATE_FOLLOW_UPS_DUE,
    CREATE_PREFERENCES,
    ...CREATE_RECALL,
    CREATE_LEARN_TOPICS,
    CREATE_LEARN_EDGES,
    CREATE_LEARN_EDGES_TARGET,
    CREATE_LEARN_OBJECTIVES,
    CREATE_LEARN_SESSIONS,
    CREATE_LEARN_TURNS,
    CREATE_LEARN_TURNS_TOPIC,
    CREATE_LEARN_TURNS_IN_PROGRESS,
    CREATE_LEARN_OBJECTIVE_EVENTS,
    CREATE_LEARN_OBJECTIVE_EVENTS_TOPIC,
    SEED_LEARN_AREAS,
    CREATE_TURN_USAGE,
    CREATE_TURN_USAGE_STARTED,
    CREATE_ROTATION_EVENTS,
    CREATE_PREFERENCE_EVENTS,
    CREATE_NOTE_EVENTS,
  ],
  upgrades: { 16: UPGRADE_TASK_STATES, 17: UPGRADE_WORKER_WHY, 18: UPGRADE_RECALL, 19: UPGRADE_CONTEXT_AUDIT, 20: UPGRADE_EVENTS },
}
