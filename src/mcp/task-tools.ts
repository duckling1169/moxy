import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import type { Task } from '../contracts/api.js'
import type { Tasks } from '../tasks/service.js'
import { asToolResult, clipped } from './tool-result.js'
import { summarizeWorker } from './worker-tools.js'

const TASK_FIELD_NAMES: Record<string, string> = { reason: 'statusReason' }

export const taskId = z.string().describe('A task id from task_create or task_list')
const readOnly = { annotations: { readOnlyHint: true } }

function acknowledge(task: Task, changed: string[]) {
  return { id: task.id, title: task.title, status: task.status, changed, revision: task.revision }
}

export function registerTaskTools(server: McpServer, tasks: Tasks): void {
  server.registerTool(
    'task_create',
    {
      title: 'Create a task',
      description: 'Record a piece of work the user asked for, with its agreed plan and how it is tested. Tasks start in_progress.',
      inputSchema: {
        title: z.string(),
        folder: z.string().optional().describe('Default worker execution folder in a repository'),
        projectIds: z.array(z.number().int().positive()).optional(),
        repos: z.array(z.string()).optional().describe('Repository roots associated with the task'),
        plan: z.string().optional(),
        testing: z.string().optional().describe("How this repo's changes are tried, such as the URL to refresh"),
      },
    },
    args =>
      asToolResult(async () =>
        acknowledge(
          await tasks.create(args),
          Object.keys(args).map(key => (key === 'folder' ? 'repoRoot' : key)),
        ),
      ),
  )

  server.registerTool(
    'task_update',
    {
      title: 'Update a task',
      description: `Update task fields or transition status. Set status="completed" with how_to_try (and revision for repo tasks) to deliver and notify the user. Use on_hold when the user parks a task, dropped when it's abandoned or replaced, and in_progress with feedback to reopen.`,
      inputSchema: {
        task_id: taskId,
        title: z.string().optional(),
        plan: z.string().optional(),
        projectIds: z.array(z.number().int().positive()).optional().describe('Replace project associations, or clear with an empty list'),
        repos: z.array(z.string()).optional().describe('Replace associated repository roots, or clear with an empty list'),
        testing: z.string().optional(),
        status: z.enum(['in_progress', 'on_hold', 'completed', 'dropped']).optional(),
        reason: z.string().optional().describe('Why the task is on hold or dropped. Required for on_hold and dropped.'),
        replaced_by: z.string().optional().describe('The task that replaces this one. Only with status="dropped".'),
        waiting_on: z
          .string()
          .optional()
          .describe(
            'One line on what you need from the user for this task. Set it when you ask them something about it; set "" once they answer.',
          ),
        revision: z.string().optional().describe('The merged commit the user tries when completing a repo task'),
        how_to_try: z.string().optional().describe("What to open or run when completing, following the repo's usual testing workflow"),
        feedback: z.string().optional().describe("The user's feedback, saved in a linked note when reopening"),
      },
    },
    ({ task_id, how_to_try, replaced_by, waiting_on, ...rest }) =>
      asToolResult(async () => {
        const updated = await tasks.update(task_id, {
          ...rest,
          ...(how_to_try !== undefined ? { howToTry: how_to_try } : {}),
          ...(replaced_by !== undefined ? { replacedBy: replaced_by } : {}),
          ...(waiting_on !== undefined ? { waitingOn: waiting_on } : {}),
        })
        const changed = [
          ...Object.keys(rest).map(key => TASK_FIELD_NAMES[key] ?? key),
          ...(how_to_try !== undefined ? ['howToTry'] : []),
          ...(replaced_by !== undefined ? ['replacedBy'] : []),
          ...(waiting_on !== undefined ? ['waitingOn'] : []),
        ]
        return acknowledge(updated, [...new Set(changed)])
      }),
  )

  server.registerTool(
    'task_get',
    {
      title: 'Read a task',
      description:
        "A task's linked note references, projects, repositories, workers and merges. Task fields are capped at 2,000 characters unless full=true. Use note_list or note_search with taskId to discover more notes.",
      inputSchema: { task_id: taskId, full: z.boolean().optional() },
      ...readOnly,
    },
    args =>
      asToolResult(() => {
        const detail = tasks.get(args.task_id)
        const task = { ...detail.task }
        if (!args.full) {
          for (const field of ['plan', 'testing', 'howToTry'] as const) {
            const text = task[field]
            if (text !== null) task[field] = clipped(text, 2000, `task_get(task_id="${task.id}", full=true)`) ?? ''
          }
        }
        return { ...detail, task, workers: detail.workers.map(summarizeWorker) }
      }),
  )

  server.registerTool('task_list', { title: 'List tasks', description: 'Every task, most recently changed first.', ...readOnly }, () =>
    asToolResult(() =>
      tasks.list().map(({ id, title, status, repoRoot, revision, statusReason, replacedBy, waitingOn }) => ({
        id,
        title,
        status,
        repoRoot,
        revision,
        statusReason,
        replacedBy,
        waitingOn,
      })),
    ),
  )
}
