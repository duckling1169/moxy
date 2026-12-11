import { LEARN_AREAS } from '../contracts/learn.js'

export const CREATE_LEARN_TOPICS = `CREATE TABLE learn_topics (
      id TEXT PRIMARY KEY, title TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags_json)),
      self_assessed INTEGER NOT NULL DEFAULT 0 CHECK (self_assessed IN (0, 1)),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT`

export const CREATE_LEARN_EDGES = `CREATE TABLE learn_edges (
      source_id TEXT NOT NULL REFERENCES learn_topics (id) ON DELETE CASCADE,
      target_id TEXT NOT NULL REFERENCES learn_topics (id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('subtopic', 'related', 'prerequisite')),
      PRIMARY KEY (source_id, target_id, kind), CHECK (source_id <> target_id)
    ) STRICT`

export const CREATE_LEARN_EDGES_TARGET = `CREATE INDEX learn_edges_target ON learn_edges (target_id, kind)`

export const CREATE_LEARN_OBJECTIVES = `CREATE TABLE learn_objectives (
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

export const CREATE_LEARN_SESSIONS = `CREATE TABLE learn_sessions (
      scope TEXT PRIMARY KEY, engine TEXT NOT NULL, model TEXT, effort TEXT,
      native_session_id TEXT, session_turns INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
    ) STRICT`

export const CREATE_LEARN_TURNS = `CREATE TABLE learn_turns (
      id INTEGER PRIMARY KEY, topic_id TEXT REFERENCES learn_topics (id) ON DELETE CASCADE,
      source TEXT NOT NULL UNIQUE, input TEXT NOT NULL, attachments_json TEXT,
      engine TEXT NOT NULL, model TEXT, effort TEXT,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
      output TEXT, error TEXT, recovery TEXT, retried_at TEXT, started_at TEXT NOT NULL, ended_at TEXT
    ) STRICT`

export const CREATE_LEARN_TURNS_TOPIC = `CREATE INDEX learn_turns_topic ON learn_turns (topic_id, id)`

export const CREATE_LEARN_TURNS_IN_PROGRESS = `CREATE INDEX learn_turns_in_progress ON learn_turns (status) WHERE status = 'in_progress'`

export const CREATE_LEARN_OBJECTIVE_EVENTS = `CREATE TABLE learn_objective_events (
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

export const CREATE_LEARN_OBJECTIVE_EVENTS_TOPIC = `CREATE INDEX learn_objective_events_topic ON learn_objective_events (topic_id, id)`

export const SEED_LEARN_AREAS = `INSERT INTO learn_topics (id, title, created_at, updated_at) VALUES ${LEARN_AREAS.map(
  area =>
    `('${area.id}', '${area.title.replaceAll("'", "''")}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
).join(', ')}`
