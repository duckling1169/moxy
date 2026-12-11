import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import type { ConversationHistory } from '../recall/history.js'
import { PROJECT_NOTE_LIMIT } from '../recall/notes.js'
import type { ProjectNotes } from '../recall/notes.js'
import { PREFERENCE_LIMITS } from '../recall/preferences.js'
import type { Preferences } from '../recall/preferences.js'

const readOnly = { annotations: { readOnlyHint: true } }

type RecallToolsDeps = {
  preferences: Preferences
  notes: ProjectNotes
  history: ConversationHistory
}

export function registerRecallTools(
  server: McpServer,
  { preferences, notes, history }: RecallToolsDeps,
  asToolResult: (work: () => unknown) => Promise<CallToolResult>,
): void {
  server.registerTool(
    'preference_list',
    {
      title: 'List preferences',
      description: 'List saved preference titles with ids and startup flags.',
      ...readOnly,
    },
    () => asToolResult(() => preferences.list()),
  )
  server.registerTool(
    'preference_get',
    {
      title: 'Get a preference',
      description: 'Read the full saved preference by id from preference_list or preference_search.',
      inputSchema: { id: z.number().int() },
      ...readOnly,
    },
    ({ id }) => asToolResult(() => preferences.get(id)),
  )
  server.registerTool(
    'preference_search',
    {
      title: 'Search preferences',
      description: 'Find saved preferences whose title or body contains every word of the query.',
      inputSchema: { query: z.string() },
      ...readOnly,
    },
    ({ query }) => asToolResult(() => preferences.search(query)),
  )
  server.registerTool(
    'preference_update',
    {
      title: 'Update a preference',
      description: 'Create a preference, or edit, delete or set the startup flag of one by id.',
      inputSchema: {
        id: z.number().int().optional().describe('Omit to create'),
        title: z.string().max(PREFERENCE_LIMITS.title).optional(),
        body: z.string().max(PREFERENCE_LIMITS.body).optional(),
        loadOnStartup: z.boolean().optional().describe('True to load its full text when a fresh session starts; default false'),
        remove: z.boolean().optional().describe('True to delete'),
      },
    },
    change => asToolResult(() => preferences.update(change)),
  )
  server.registerTool(
    'notes_read',
    {
      title: 'Read project notes',
      description: 'Read lasting notes for a repository, or list repositories that have saved notes.',
      inputSchema: { repo: z.string().optional().describe('A folder in the repository; omit to list saved notes') },
      ...readOnly,
    },
    ({ repo }) => asToolResult(() => (repo === undefined ? notes.list() : notes.read(repo))),
  )
  server.registerTool(
    'notes_update',
    {
      title: 'Update project notes',
      description: 'Replace a repository note with short lasting context and decisions. Pass an empty body to delete it.',
      inputSchema: {
        repo: z.string().describe('A folder in the repository'),
        body: z.string().max(PROJECT_NOTE_LIMIT),
      },
    },
    ({ repo, body }) => asToolResult(() => notes.update(repo, body)),
  )
  server.registerTool(
    'history_search',
    {
      title: 'Search conversation history',
      description: 'Search earlier user and Moxy messages by space-separated words and optional ISO date bounds.',
      inputSchema: {
        words: z.string(),
        since: z.string().optional(),
        until: z.string().optional(),
        limit: z.number().int().min(1).max(10).optional(),
      },
      ...readOnly,
    },
    args => asToolResult(() => history.search(args)),
  )
  server.registerTool(
    'history_read',
    {
      title: 'Read conversation around a hit',
      description:
        'Read a message by ref from history_search along with surrounding messages in timeline order. Pass offset, a character index, to read the rest of a long message.',
      inputSchema: {
        ref: z.string(),
        around: z.number().int().min(0).max(10).optional(),
        offset: z.number().int().min(0).optional(),
      },
      ...readOnly,
    },
    args => asToolResult(() => history.read(args)),
  )
}
