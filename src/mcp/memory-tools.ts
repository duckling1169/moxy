import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import type { ConversationHistory } from '../memory/history.js'
import { INSTRUCTIONS_LIMIT } from '../memory/memory.js'
import type { Memory } from '../memory/memory.js'
import { PROJECT_NOTE_LIMIT } from '../memory/notes.js'
import type { ProjectNotes } from '../memory/notes.js'
import { PREFERENCE_LIMITS } from '../memory/preferences.js'
import type { Preferences } from '../memory/preferences.js'

const readOnly = { annotations: { readOnlyHint: true } }

type MemoryToolsDeps = {
  memory: Memory
  preferences: Preferences
  notes: ProjectNotes
  history: ConversationHistory
}

export function registerMemoryTools(
  server: McpServer,
  { memory, preferences, notes, history }: MemoryToolsDeps,
  asToolResult: (work: () => unknown) => Promise<CallToolResult>,
): void {
  server.registerTool(
    'memory_read',
    {
      title: 'Read standing instructions',
      description: "Read the user's standing instructions.",
      ...readOnly,
    },
    () => asToolResult(() => memory.read()),
  )
  server.registerTool(
    'memory_update',
    {
      title: 'Update standing instructions',
      description: "Replace the user's standing instructions.",
      inputSchema: { instructions: z.string().max(INSTRUCTIONS_LIMIT) },
    },
    ({ instructions }) => asToolResult(() => memory.update(instructions)),
  )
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
        loadOnStartup: z.boolean().optional().describe('True to load its full text at every startup; default false'),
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
      description: 'Read a message by ref from history_search along with surrounding messages in timeline order.',
      inputSchema: {
        ref: z.string(),
        around: z.number().int().min(0).max(10).optional(),
      },
      ...readOnly,
    },
    args => asToolResult(() => history.read(args)),
  )
}
