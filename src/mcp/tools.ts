import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import type { Task } from '../contracts/api.js'
import { ENGINES } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import { MOXY_MCP_NAME } from '../contracts/mcp.js'
import type { Limits } from '../engines/limits/service.js'
import { checkModelChoice } from '../engines/models.js'
import type { ModelCatalog } from '../engines/models.js'
import { FOLLOW_UP_PROMPT_LIMIT } from '../orchestrator/follow-ups.js'
import type { FollowUps } from '../orchestrator/follow-ups.js'
import type { Orchestrator } from '../orchestrator/service.js'
import type { ConversationHistory } from '../recall/history.js'
import type { ProjectNotes } from '../recall/notes.js'
import type { Preferences } from '../recall/preferences.js'
import type { SkillLibrary } from '../shared/skills.js'
import { messageText } from '../workers/prompt.js'
import type { Tasks } from '../tasks/service.js'
import type { Workers } from '../workers/service.js'
import type { UsageStore } from '../usage/store.js'
import type { Restarter } from '../platform/restart.js'
import { registerRecallTools } from './recall-tools.js'
import { registerSkillTools } from './skill-tools.js'
import { asToolResult, clipped } from './tool-result.js'
import { registerRestartTool } from './restart-tool.js'
import { registerUsageTools } from './usage-tools.js'
import { registerWorkerReadTools, summarizeWorker } from './worker-tools.js'

export type OrchestratorToolsDeps = {
  orchestrator: Orchestrator
  workers: Workers
  tasks: Tasks
  models: Pick<ModelCatalog, 'get'>
  limits: Pick<Limits, 'snapshot'>
  followUps: FollowUps
  skills: SkillLibrary
  preferences: Preferences
  notes: ProjectNotes
  history: ConversationHistory
  usage: UsageStore
  restart: Pick<Restarter, 'request'>
}

const workerId = z.string().describe('A worker id from worker_start or worker_list')
const TASK_FIELD_NAMES: Record<string, string> = { feedback: 'notes', reason: 'statusReason' }

const taskId = z.string().describe('A task id from task_create or task_list')
const readOnly = { annotations: { readOnlyHint: true } }

function acknowledge(task: Task, changed: string[]) {
  return { id: task.id, title: task.title, status: task.status, changed, revision: task.revision }
}

export function createOrchestratorMcpServer(
  { orchestrator, workers, tasks, models, limits, followUps, skills, preferences, notes, history, usage, restart }: OrchestratorToolsDeps,
  version: string,
): McpServer {
  const server = new McpServer({ name: MOXY_MCP_NAME, version })

  server.registerTool(
    'image_attach',
    { description: 'Attach a local PNG, JPEG, WebP or GIF to this reply.', inputSchema: { path: z.string(), name: z.string().optional() } },
    ({ path, name }) => asToolResult(() => orchestrator.attachImage(path, name)),
  )

  registerRecallTools(server, { preferences, notes, history }, asToolResult)
  registerSkillTools(server, skills, asToolResult)
  registerWorkerReadTools(server, { workers, usage }, asToolResult)
  registerUsageTools(server, usage, asToolResult)
  registerRestartTool(server, restart, asToolResult)

  server.registerTool(
    'follow_up_create',
    {
      title: 'Schedule a follow-up',
      description:
        'Schedule a future inbox message, such as checking a task when limits reset. A follow-up is not a new user message and cannot accept tasks.',
      inputSchema: {
        due_at: z.string(),
        prompt: z.string().max(FOLLOW_UP_PROMPT_LIMIT),
      },
    },
    args => asToolResult(() => followUps.schedule({ dueAt: args.due_at, prompt: args.prompt })),
  )

  server.registerTool(
    'follow_up_cancel',
    {
      title: 'Cancel a follow-up',
      description: 'Cancel a pending follow-up timer.',
      inputSchema: { id: z.string() },
    },
    args => asToolResult(() => followUps.cancel(args.id)),
  )

  server.registerTool(
    'follow_up_list',
    {
      title: 'List pending follow-ups',
      description: 'List pending follow-up timers.',
      ...readOnly,
    },
    () => asToolResult(() => followUps.list().filter(timer => timer.status === 'pending')),
  )

  server.registerTool(
    'model_list',
    {
      title: 'List engine models',
      description: 'Discover the models and effort levels reported by this engine. Opening an ACP session sends no prompt.',
      inputSchema: { engine: z.enum(ENGINES as [Engine, ...Engine[]]) },
      ...readOnly,
    },
    ({ engine }) => asToolResult(() => models.get(engine)),
  )

  server.registerTool(
    'limit_list',
    {
      title: 'Read engine limits',
      description: 'Cached engine limits with observation time, staleness and errors. Does not spend a Claude probe turn.',
      ...readOnly,
    },
    () => asToolResult(() => limits.snapshot()),
  )

  server.registerTool(
    'task_create',
    {
      title: 'Create a task',
      description: 'Record a piece of work the user asked for, with its repo, agreed plan and how it is tested. Tasks start in_progress.',
      inputSchema: {
        title: z.string(),
        folder: z.string().optional().describe('A folder in the repo the task changes; omit for work outside any repo'),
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
      description: `Update task fields (title, plan, notes, testing) or transition status. Set status="completed" with how_to_try (and revision for repo tasks) to deliver and notify the user. Use on_hold when the user parks a task, dropped when it's abandoned or replaced, and in_progress with feedback to reopen.`,
      inputSchema: {
        task_id: taskId,
        title: z.string().optional(),
        plan: z.string().optional(),
        notes: z.string().optional(),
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
        feedback: z.string().optional().describe("The user's feedback, appended to notes when reopening"),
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
      description: "A task's notes, workers and merges. Long text is capped at 2,000 characters per field; full=true reads all text.",
      inputSchema: { task_id: taskId, full: z.boolean().optional() },
      ...readOnly,
    },
    args =>
      asToolResult(() => {
        const detail = tasks.get(args.task_id)
        const task = { ...detail.task }
        if (!args.full) {
          for (const field of ['plan', 'notes', 'testing', 'howToTry'] as const) {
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

  server.registerTool(
    'worker_start',
    {
      title: 'Start a worker',
      description:
        'Start a coding worker and return at once. In a git repo the worker gets its own worktree on a moxy/ branch; elsewhere it ' +
        'works in the folder. Give task_id so the worker belongs to a task. When its turn ends you receive a message about it, so end ' +
        'your turn instead of waiting.',
      inputSchema: {
        skills: z.array(z.string()).optional(),
        task_id: taskId.optional(),
        folder: z.string().optional().describe("Absolute path to work in; defaults to the task's repo"),
        engine: z.enum(ENGINES as [Engine, ...Engine[]]).describe('Which engine does the work'),
        title: z
          .string()
          .describe(
            'What this worker is doing, in a few plain words, e.g. "Task states and Needs you flag". Shown as its heading; the branch name is made from it.',
          ),
        why: z.string().describe('Two or three plain sentences: what the user asked for and why it matters.'),
        task: z
          .string()
          .describe(
            "What to do, including decisions that apply, what's out of scope and files to start from. Use repo-relative paths and point to files instead of pasting them.",
          ),
        check: z.string().describe('How to verify the result.'),
        model: z.string().optional().describe('Required when model_list lists models for this engine. Pick one; never rely on a default'),
        effort: z
          .string()
          .optional()
          .describe('Required when the model offers effort levels. Higher effort spends much more limit; use it only for hard work'),
      },
    },
    ({ task_id, folder, skills: skillNames, ...rest }) =>
      asToolResult(async () => {
        const attached = skills.resolve(skillNames)
        checkModelChoice(await models.get(rest.engine), rest.model, rest.effort)
        if (task_id) return summarizeWorker(await tasks.startWorker(task_id, { ...rest, skills: attached, folder }))
        if (!folder) throw new Error('give a folder or a task_id')
        return summarizeWorker(await workers.start({ ...rest, skills: attached, folder }))
      }),
  )

  server.registerTool(
    'worker_message',
    {
      title: 'Send a worker a follow-up',
      description:
        'Continue a worker that has finished its turn, in the same conversation. Returns at once; you receive a message when it ends.',
      inputSchema: { worker_id: workerId, text: z.string().describe('What to tell the worker'), skills: z.array(z.string()).optional() },
    },
    args =>
      asToolResult(async () => summarizeWorker(await workers.message(args.worker_id, messageText(args.text, skills.resolve(args.skills))))),
  )

  server.registerTool(
    'worker_stop',
    {
      title: 'Stop a worker',
      description: "Stop a worker's current turn. Its worktree and history stay, and it can be messaged again.",
      inputSchema: { worker_id: workerId },
    },
    async args => asToolResult(async () => summarizeWorker(await workers.stop(args.worker_id))),
  )

  server.registerTool(
    'worker_merge',
    {
      title: "Merge a worker's branch",
      description:
        "Commit the worker's remaining changes and merge its branch into the repo's main checkout, one merge per repo at a time. " +
        'Fails, and leaves the checkout untouched, when it has uncommitted changes, is on another branch, or conflicts; resolve that with ' +
        'a worker or a question, then merge again. Verify the combined result before completing the task.',
      inputSchema: { task_id: taskId, worker_id: workerId },
    },
    args => asToolResult(() => tasks.merge(args.task_id, args.worker_id)),
  )

  return server
}
