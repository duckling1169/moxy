import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import type { SkillLibrary } from '../shared/skills.js'

export function registerSkillTools(
  server: McpServer,
  skills: SkillLibrary,
  asToolResult: (work: () => unknown) => Promise<CallToolResult>,
): void {
  server.registerTool(
    'skill_list',
    {
      title: 'List skills',
      description:
        'List built-in and user skills with name, one-line description, absolute SKILL.md path and source. A user skill replaces a built-in one with the same name.',
      annotations: { readOnlyHint: true },
    },
    () => asToolResult(() => skills.list()),
  )
  server.registerTool(
    'skill_save',
    {
      title: 'Save a user skill',
      description: 'Create or replace a user skill. The name is lowercase letters, digits and single hyphens.',
      inputSchema: {
        name: z.string(),
        description: z.string().describe('One line saying what the skill does and when to use it'),
        body: z.string().describe('The skill text that follows the frontmatter'),
      },
    },
    input => asToolResult(() => skills.save(input)),
  )
  server.registerTool(
    'skill_delete',
    {
      title: 'Delete a user skill',
      description: 'Delete a user skill folder by name. Built-in skills cannot be deleted.',
      inputSchema: { name: z.string() },
    },
    ({ name }) => asToolResult(() => skills.remove(name)),
  )
}
