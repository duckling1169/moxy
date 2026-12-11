import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import type { ConversationHistory } from '../recall/history.js'
import { PREFERENCE_LIMITS } from '../recall/preferences.js'
import type { Preferences } from '../recall/preferences.js'

const readOnly = { annotations: { readOnlyHint: true } }

type RecallToolsDeps = {
  preferences: Preferences
  history: ConversationHistory
}

export function registerRecallTools(
  server: McpServer,
  { preferences, history }: RecallToolsDeps,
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
      description: 'Read the saved preference by id. Specify a revision from preference_history to read an older or deleted entry.',
      inputSchema: { id: z.number().int(), revision: z.number().int().positive().optional() },
      ...readOnly,
    },
    ({ id, revision }) => asToolResult(() => preferences.get(id, revision)),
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
    'preference_history',
    {
      description: 'Read saved revisions of a preference, including deleted entries.',
      inputSchema: {
        id: z.number().int().positive(),
        limit: z.number().int().positive().optional(),
        offset: z.number().int().nonnegative().optional(),
      },
      ...readOnly,
    },
    args => asToolResult(() => preferences.history(args)),
  )
  server.registerTool(
    'preference_restore',
    {
      description: 'Restore a preference revision and its startup flag as a new revision.',
      inputSchema: { id: z.number().int().positive(), revision: z.number().int().positive() },
    },
    args =>
      asToolResult(() => {
        const { id, title, loadOnStartup, updatedAt } = preferences.restore(args)
        return { id, title, loadOnStartup, updatedAt }
      }),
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
