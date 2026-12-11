import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import type { NoteMeta } from '../contracts/recall.js'
import type { Notes } from '../recall/notes.js'
import { asToolResult } from './tool-result.js'

const id = z.number().int().positive()
const text = z.string().min(1)
const links = {
  taskIds: z.array(text).optional(),
  projectIds: z.array(id).optional(),
  repos: z.array(text).optional(),
}
const page = { limit: id.optional(), offset: z.number().int().nonnegative().optional() }
const scope = {
  ...page,
  taskId: text.optional(),
  projectId: id.optional(),
  repo: text.optional().describe('Exact stored repository root'),
  includeDeleted: z.boolean().optional(),
}
const readOnly = { annotations: { readOnlyHint: true } }

function acknowledge({ id, revision, deletedAt }: NoteMeta) {
  return { id, revision, deleted: deletedAt !== null }
}

export function registerNoteTools(server: McpServer, notes: Notes): void {
  server.registerTool(
    'note_list',
    {
      description: 'List current notes by optional association. Pass nextOffset as offset with the same filters to continue.',
      inputSchema: scope,
      ...readOnly,
    },
    args => asToolResult(() => notes.list(args)),
  )
  server.registerTool(
    'note_search',
    {
      description:
        'Find notes by keywords in the title and body, with short matching excerpts and optional association filters. Default five hits. Pass nextOffset as offset with the same query and filters to continue.',
      inputSchema: { query: text, ...scope },
      ...readOnly,
    },
    args => asToolResult(() => notes.search(args)),
  )
  server.registerTool(
    'note_read',
    {
      description:
        'Read up to 4,000 characters of one note. To continue, pass its id, revision and nextOffset as offset. Specify a revision to read old or deleted versions.',
      inputSchema: { id, revision: id.optional(), offset: page.offset },
      ...readOnly,
    },
    args => asToolResult(() => notes.read(args)),
  )
  server.registerTool(
    'note_create',
    {
      description: 'Create a focused Markdown note with optional task, project and repository links.',
      inputSchema: { title: text, body: text, ...links },
    },
    args => asToolResult(() => acknowledge(notes.create(args))),
  )
  server.registerTool(
    'note_update',
    {
      description: 'Revise a note. Supplied association lists replace the links of that type. Use an empty list to clear them.',
      inputSchema: { id, title: text.optional(), body: text.optional(), ...links },
    },
    args => asToolResult(() => acknowledge(notes.update(args))),
  )
  server.registerTool(
    'note_delete',
    { description: 'Delete a note from current discovery and retain its revision history.', inputSchema: { id } },
    ({ id }) => asToolResult(() => acknowledge(notes.delete(id))),
  )
  server.registerTool(
    'note_history',
    {
      description: 'List note revisions, including deletions. Use note_read with a revision for text.',
      inputSchema: { id, ...page },
      ...readOnly,
    },
    args => asToolResult(() => notes.history(args)),
  )
  server.registerTool(
    'note_restore',
    { description: 'Restore a note revision with its body and links as a new current revision.', inputSchema: { id, revision: id } },
    args => asToolResult(() => acknowledge(notes.restore(args))),
  )
}
