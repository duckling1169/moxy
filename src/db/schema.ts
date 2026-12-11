import { LEARN_AREAS } from '../contracts/learn.js'
import type { Schema } from './database.js'

const CREATE_TASKS = `CREATE TABLE tasks (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, repo_root TEXT,
      plan TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', testing TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed')),
      revision TEXT, how_to_try TEXT, superseded_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT`

const CREATE_WORKERS = `CREATE TABLE workers (id TEXT PRIMARY KEY, task_id TEXT REFERENCES tasks (id), title TEXT NOT NULL, engine TEXT NOT NULL, model TEXT, effort TEXT, folder TEXT NOT NULL, cwd TEXT NOT NULL, repo_root TEXT, branch TEXT, base TEXT, base_commit TEXT, native_session_id TEXT, created_at TEXT NOT NULL) STRICT`

const CREATE_WORKER_TURNS = `CREATE TABLE worker_turns (
      worker_id TEXT NOT NULL REFERENCES workers (id), number INTEGER NOT NULL, model TEXT, effort TEXT,
      input TEXT NOT NULL, sender TEXT NOT NULL DEFAULT 'moxy' CHECK (sender IN ('moxy', 'user')), output TEXT,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      error TEXT, started_at TEXT NOT NULL, ended_at TEXT, PRIMARY KEY (worker_id, number)
    ) STRICT`

const CREATE_WORKER_TURNS_IN_PROGRESS = `CREATE INDEX worker_turns_in_progress ON worker_turns (status) WHERE status = 'in_progress'`

const CREATE_MERGES = `CREATE TABLE merges (
      id INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks (id), worker_id TEXT NOT NULL REFERENCES workers (id),
      repo_root TEXT NOT NULL, branch TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      revision TEXT, error TEXT, started_at TEXT NOT NULL, ended_at TEXT
    ) STRICT`

const CREATE_ORCHESTRATOR = `CREATE TABLE orchestrator (
      id INTEGER PRIMARY KEY CHECK (id = 1), engine TEXT NOT NULL, model TEXT, effort TEXT, native_session_id TEXT,
      session_epoch INTEGER NOT NULL DEFAULT 0, session_chars INTEGER NOT NULL DEFAULT 0, session_turns INTEGER NOT NULL DEFAULT 0,
      context_used INTEGER, context_limit INTEGER
    ) STRICT`

const CREATE_ORCHESTRATOR_TURNS = `CREATE TABLE orchestrator_turns (
      id INTEGER PRIMARY KEY, engine TEXT NOT NULL, model TEXT, effort TEXT,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      output TEXT, error TEXT, started_at TEXT NOT NULL, ended_at TEXT, retried_at TEXT,
      session_epoch INTEGER NOT NULL DEFAULT 0, recovery TEXT
    ) STRICT`

const CREATE_INBOX = `CREATE TABLE inbox (
      id INTEGER PRIMARY KEY, source TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('user_message', 'worker_turn_ended', 'follow_up')),
      body TEXT NOT NULL, received_at TEXT NOT NULL,
      orchestrator_turn_id INTEGER REFERENCES orchestrator_turns (id), interrupted_deliveries INTEGER NOT NULL DEFAULT 0
    ) STRICT`

const CREATE_INBOX_PENDING = `CREATE INDEX inbox_pending ON inbox (id) WHERE orchestrator_turn_id IS NULL`

const CREATE_FOLLOW_UPS = `CREATE TABLE follow_ups (
      id TEXT PRIMARY KEY, source TEXT NOT NULL UNIQUE, prompt TEXT NOT NULL, due_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'cancelled')),
      created_at TEXT NOT NULL, ended_at TEXT
    ) STRICT`

const CREATE_FOLLOW_UPS_DUE = `CREATE INDEX follow_ups_due ON follow_ups (due_at) WHERE status = 'pending'`

const CREATE_PROJECT_NOTES = `CREATE TABLE project_notes (repo_root TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT`

const CREATE_LEARN_TOPICS = `CREATE TABLE learn_topics (
      id TEXT PRIMARY KEY, title TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags_json)),
      self_assessed INTEGER NOT NULL DEFAULT 0 CHECK (self_assessed IN (0, 1)),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT`

const CREATE_LEARN_EDGES = `CREATE TABLE learn_edges (
      source_id TEXT NOT NULL REFERENCES learn_topics (id) ON DELETE CASCADE,
      target_id TEXT NOT NULL REFERENCES learn_topics (id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('subtopic', 'related', 'prerequisite')),
      PRIMARY KEY (source_id, target_id, kind), CHECK (source_id <> target_id)
    ) STRICT`

const CREATE_LEARN_EDGES_TARGET = `CREATE INDEX learn_edges_target ON learn_edges (target_id, kind)`

const CREATE_LEARN_OBJECTIVES = `CREATE TABLE learn_objectives (
      id INTEGER PRIMARY KEY,
      topic_id TEXT NOT NULL REFERENCES learn_topics (id) ON DELETE CASCADE,
      position INTEGER NOT NULL CHECK (position >= 0),
      label TEXT NOT NULL, pass_bar TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'untested' CHECK (state IN ('untested', 'limited', 'proficient')),
      last_tested_at TEXT, next_review_at TEXT,
      review_streak INTEGER NOT NULL DEFAULT 0 CHECK (review_streak >= 0),
      evidence_quote TEXT, rationale TEXT, updated_at TEXT NOT NULL,
      UNIQUE (topic_id, position)
    ) STRICT`

const CREATE_LEARN_SESSIONS = `CREATE TABLE learn_sessions (
      scope TEXT PRIMARY KEY, engine TEXT NOT NULL, model TEXT, effort TEXT,
      native_session_id TEXT, session_turns INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
    ) STRICT`

const CREATE_LEARN_TURNS = `CREATE TABLE learn_turns (
      id INTEGER PRIMARY KEY, topic_id TEXT REFERENCES learn_topics (id) ON DELETE CASCADE,
      source TEXT NOT NULL UNIQUE, input TEXT NOT NULL, attachments_json TEXT,
      engine TEXT NOT NULL, model TEXT, effort TEXT,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      output TEXT, error TEXT, recovery TEXT, retried_at TEXT, started_at TEXT NOT NULL, ended_at TEXT
    ) STRICT`

const CREATE_LEARN_TURNS_TOPIC = `CREATE INDEX learn_turns_topic ON learn_turns (topic_id, id)`

const CREATE_LEARN_TURNS_IN_PROGRESS = `CREATE INDEX learn_turns_in_progress ON learn_turns (status) WHERE status = 'in_progress'`

const CREATE_LEARN_OBJECTIVE_EVENTS = `CREATE TABLE learn_objective_events (
      id INTEGER PRIMARY KEY,
      objective_id INTEGER NOT NULL REFERENCES learn_objectives (id) ON DELETE CASCADE,
      topic_id TEXT NOT NULL REFERENCES learn_topics (id) ON DELETE CASCADE,
      turn_id INTEGER REFERENCES learn_turns (id) ON DELETE SET NULL,
      previous_state TEXT NOT NULL CHECK (previous_state IN ('untested', 'limited', 'proficient')),
      state TEXT NOT NULL CHECK (state IN ('untested', 'limited', 'proficient')),
      quote TEXT NOT NULL, rationale TEXT NOT NULL,
      quick_check INTEGER NOT NULL DEFAULT 0 CHECK (quick_check IN (0, 1)),
      created_at TEXT NOT NULL
    ) STRICT`

const CREATE_LEARN_OBJECTIVE_EVENTS_TOPIC = `CREATE INDEX learn_objective_events_topic ON learn_objective_events (topic_id, id)`

const SEED_LEARN_AREAS = `INSERT INTO learn_topics (id, title, created_at, updated_at) VALUES ${LEARN_AREAS.map(
  area =>
    `('${area.id}', '${area.title.replaceAll("'", "''")}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
).join(', ')}`

const TURN_STATUS_SQL = `CASE status
        WHEN 'running' THEN 'in_progress'
        WHEN 'finished' THEN 'completed'
        WHEN 'failed' THEN 'failed'
        ELSE 'cancelled'
      END`

const UPGRADE_V3_TO_V4: readonly string[] = [
  `ALTER TABLE tasks RENAME TO tasks_v3`,
  CREATE_TASKS,
  `INSERT INTO tasks (id, title, repo_root, plan, notes, testing, status, revision, how_to_try, superseded_by, created_at, updated_at)
   SELECT id, title, repo_root, plan, notes, testing,
     CASE status WHEN 'done' THEN 'completed' ELSE 'in_progress' END,
     revision, how_to_try, superseded_by, created_at, updated_at
   FROM tasks_v3`,
  `DROP TABLE tasks_v3`,
  `DROP INDEX IF EXISTS worker_turns_running`,
  `ALTER TABLE worker_turns RENAME TO worker_turns_v3`,
  CREATE_WORKER_TURNS,
  `INSERT INTO worker_turns (worker_id, number, model, effort, input, output, status, error, started_at, ended_at)
   SELECT worker_id, number, model, effort, input, output, ${TURN_STATUS_SQL}, error, started_at, ended_at
   FROM worker_turns_v3`,
  `DROP TABLE worker_turns_v3`,
  CREATE_WORKER_TURNS_IN_PROGRESS,
  CREATE_MERGES,
  `INSERT INTO merges (id, task_id, worker_id, repo_root, branch, status, revision, error, started_at, ended_at)
   SELECT id, task_id, worker_id, repo_root, branch,
     CASE status
       WHEN 'running' THEN 'in_progress'
       WHEN 'merged' THEN 'completed'
       WHEN 'refused' THEN 'failed'
       ELSE 'cancelled'
     END,
     revision, error, started_at, ended_at
   FROM integrations`,
  `DROP TABLE integrations`,
  CREATE_ORCHESTRATOR,
  `INSERT INTO orchestrator (id, engine, model, effort, native_session_id, session_epoch, session_chars, session_turns, context_used, context_limit)
   SELECT id, engine, model, effort, native_session_id, session_epoch, session_chars, session_turns, context_used, context_limit
   FROM leader`,
  `DROP TABLE leader`,
  CREATE_ORCHESTRATOR_TURNS,
  `INSERT INTO orchestrator_turns (id, engine, model, effort, status, output, error, started_at, ended_at, retried_at, session_epoch, recovery)
   SELECT id, engine, model, effort, ${TURN_STATUS_SQL}, output, error, started_at, ended_at, retried_at, session_epoch,
     CASE
       WHEN recovery IS NULL THEN NULL
       WHEN json_extract(recovery, '$.provider') IS NOT NULL
         THEN json_remove(json_set(recovery, '$.engine', json_extract(recovery, '$.provider')), '$.provider')
       ELSE recovery
     END
   FROM leader_turns`,
  `DROP TABLE leader_turns`,
  `DROP INDEX IF EXISTS inbox_pending`,
  `ALTER TABLE inbox RENAME TO inbox_v3`,
  CREATE_INBOX,
  `INSERT INTO inbox (id, source, kind, body, received_at, orchestrator_turn_id, interrupted_deliveries)
   SELECT id, source, kind, body, received_at, leader_turn_id, interrupted_deliveries
   FROM inbox_v3`,
  `DROP TABLE inbox_v3`,
  CREATE_INBOX_PENDING,
  `DROP INDEX IF EXISTS follow_ups_due`,
  `ALTER TABLE follow_ups RENAME TO follow_ups_v3`,
  CREATE_FOLLOW_UPS,
  `INSERT INTO follow_ups (id, source, prompt, due_at, status, created_at, ended_at)
   SELECT id, source, prompt, due_at,
     CASE status WHEN 'done' THEN 'completed' ELSE status END,
     created_at, ended_at
   FROM follow_ups_v3`,
  `DROP TABLE follow_ups_v3`,
  CREATE_FOLLOW_UPS_DUE,
]

const UPGRADE_V4_TO_V5: readonly string[] = [
  `DROP INDEX IF EXISTS worker_turns_in_progress`,
  `ALTER TABLE worker_turns RENAME TO worker_turns_v4`,
  CREATE_WORKER_TURNS,
  `INSERT INTO worker_turns (worker_id, number, model, effort, input, sender, output, status, error, started_at, ended_at)
   SELECT worker_id, number, model, effort, input, 'moxy', output, status, error, started_at, ended_at
   FROM worker_turns_v4`,
  `DROP TABLE worker_turns_v4`,
  CREATE_WORKER_TURNS_IN_PROGRESS,
]

const UPGRADE_V5_TO_V6: readonly string[] = [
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
]

const UPGRADE_V6_TO_V7 = [
  'ALTER TABLE orchestrator_turns ADD COLUMN summary TEXT',
  'ALTER TABLE orchestrator_turns ADD COLUMN collapsed INTEGER NOT NULL DEFAULT 0',
]

const UPGRADE_V7_TO_V8 = [
  "ALTER TABLE orchestrator_turns ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(attachments_json))",
]

const UPGRADE_V8_TO_V9 = [
  "ALTER TABLE orchestrator_turns ADD COLUMN progress_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(progress_json))",
]

const UPGRADE_V9_TO_V10 = [
  `ALTER TABLE worker_turns ADD COLUMN diagnostics_json TEXT NOT NULL DEFAULT '{"stopReason":null,"toolStepCount":0,"toolSteps":[],"warnings":[]}' CHECK (json_valid(diagnostics_json))`,
]

const CREATE_TURN_USAGE = `CREATE TABLE turn_usage (
      role TEXT NOT NULL CHECK (role IN ('orchestrator', 'worker')),
      worker_id TEXT NOT NULL DEFAULT '', turn INTEGER NOT NULL,
      engine TEXT NOT NULL, model TEXT, effort TEXT, started_at TEXT NOT NULL, ended_at TEXT NOT NULL,
      calls INTEGER, input_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, output_tokens INTEGER,
      context_used INTEGER, context_size INTEGER,
      PRIMARY KEY (role, worker_id, turn)
    ) STRICT`

const CREATE_TURN_USAGE_STARTED = `CREATE INDEX turn_usage_started ON turn_usage (started_at)`

const UPGRADE_V10_TO_V11 = [CREATE_TURN_USAGE, CREATE_TURN_USAGE_STARTED]

const UPGRADE_V11_TO_V12 = ['ALTER TABLE orchestrator_turns ADD COLUMN suggestion TEXT']

const UPGRADE_V12_TO_V13 = [
  'ALTER TABLE orchestrator ADD COLUMN baseline_tokens INTEGER',
  'ALTER TABLE orchestrator ADD COLUMN context_tokens INTEGER',
]

export const MOXY_SCHEMA: Schema = {
  version: 13,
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
    `CREATE TABLE memory (id INTEGER PRIMARY KEY CHECK (id = 1), instructions TEXT NOT NULL DEFAULT '', preferences TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL) STRICT`,
    `INSERT INTO memory (id, updated_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    CREATE_PROJECT_NOTES,
    ...UPGRADE_V5_TO_V6,
    ...UPGRADE_V6_TO_V7,
    ...UPGRADE_V7_TO_V8,
    ...UPGRADE_V8_TO_V9,
    ...UPGRADE_V9_TO_V10,
    ...UPGRADE_V10_TO_V11,
    ...UPGRADE_V11_TO_V12,
    ...UPGRADE_V12_TO_V13,
  ],
  upgrades: {
    3: [CREATE_PROJECT_NOTES],
    4: UPGRADE_V3_TO_V4,
    5: UPGRADE_V4_TO_V5,
    6: UPGRADE_V5_TO_V6,
    7: UPGRADE_V6_TO_V7,
    8: UPGRADE_V7_TO_V8,
    9: UPGRADE_V8_TO_V9,
    10: UPGRADE_V9_TO_V10,
    11: UPGRADE_V10_TO_V11,
    12: UPGRADE_V11_TO_V12,
    13: UPGRADE_V12_TO_V13,
  },
}
