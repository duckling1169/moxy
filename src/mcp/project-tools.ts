import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import type { Projects } from '../recall/projects.js'
import { asToolResult } from './tool-result.js'

const id = z.number().int().positive()
const text = z.string().min(1)
const links = { taskIds: z.array(text).optional(), repos: z.array(text).optional() }
const readOnly = { annotations: { readOnlyHint: true } }

export function registerProjectTools(server: McpServer, projects: Projects): void {
  server.registerTool(
    'project_list',
    {
      description:
        'Discover internal projects by optional task or repository association. Pass nextOffset as offset with the same filters to continue.',
      inputSchema: {
        taskId: text.optional(),
        repo: text.optional(),
        includeRetired: z.boolean().optional(),
        limit: id.optional(),
        offset: z.number().int().nonnegative().optional(),
      },
      ...readOnly,
    },
    args => asToolResult(() => projects.list(args)),
  )
  server.registerTool(
    'project_read',
    { description: 'Read an internal project and its associations, including a retired project by id.', inputSchema: { id }, ...readOnly },
    ({ id }) => asToolResult(() => projects.read(id)),
  )
  server.registerTool(
    'project_create',
    {
      description: 'Create an internal project for an ongoing purpose, with optional task and repository associations.',
      inputSchema: { name: text, purpose: text, ...links },
    },
    args => asToolResult(() => projects.create(args)),
  )
  server.registerTool(
    'project_update',
    {
      description:
        'Revise a project or change its associations. Supplied association lists replace the links of that type. Use an empty list to clear them.',
      inputSchema: { id, name: text.optional(), purpose: text.optional(), ...links },
    },
    args => asToolResult(() => projects.update(args)),
  )
  server.registerTool(
    'project_retire',
    { description: 'Retire an internal project and keep its existing associations.', inputSchema: { id } },
    ({ id }) => asToolResult(() => projects.retire(id)),
  )
}
