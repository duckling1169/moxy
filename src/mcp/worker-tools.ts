import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import type { Worker } from '../contracts/api.js'
import { NO_TURN_USAGE } from '../contracts/usage.js'
import { usageLine } from '../usage/format.js'
import type { UsageStore } from '../usage/store.js'
import type { Workers } from '../workers/service.js'
import { clipped } from './tool-result.js'

export function summarizeWorker(worker: Worker) {
  return {
    id: worker.id,
    task: worker.taskId,
    title: worker.title,
    engine: worker.engine,
    model: worker.model,
    effort: worker.effort,
    status: worker.status,
    turns: worker.turnCount,
    cwd: worker.cwd,
    branch: worker.repo?.branch ?? null,
  }
}

export function registerWorkerReadTools(
  server: McpServer,
  { workers, usage }: { workers: Workers; usage: UsageStore },
  asToolResult: (work: () => unknown) => Promise<CallToolResult>,
): void {
  const workerId = z.string().describe('A worker id from worker_start or worker_list')
  const readOnly = { annotations: { readOnlyHint: true } }
  server.registerTool(
    'worker_list',
    {
      title: 'List workers',
      description: 'Recent workers, newest first (20 by default). Page with offset/limit; active=true filters to in_progress workers.',
      inputSchema: {
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(100).optional(),
        active: z.boolean().optional(),
      },
      ...readOnly,
    },
    args =>
      asToolResult(() => {
        const all = workers.list().filter(worker => !args.active || worker.status === 'in_progress')
        const offset = args.offset ?? 0
        const page = all.slice(offset, offset + (args.limit ?? 20))
        const nextOffset = offset + page.length
        return {
          workers: page.map(summarizeWorker),
          total: all.length,
          nextOffset: nextOffset < all.length ? nextOffset : null,
          omitted:
            nextOffset < all.length
              ? `${all.length - nextOffset} worker(s) omitted; worker_list(offset=${nextOffset}${args.active ? ', active=true' : ''})`
              : null,
        }
      }),
  )

  server.registerTool(
    'worker_result',
    {
      title: "Read a worker's result",
      description:
        'Latest turn (4,000 characters per text field) and diff (8,000 characters). Select turn by number; full=true reads all text and, without turn, all turns.',
      inputSchema: {
        worker_id: workerId,
        diff: z.boolean().optional().describe('Include the diff; default true'),
        turn: z.number().int().min(1).optional(),
        full: z.boolean().optional(),
      },
      ...readOnly,
    },
    args =>
      asToolResult(async () => {
        const result = await workers.result(args.worker_id, { diff: args.diff ?? true, fullDiff: true })
        let selected = result.turns.slice(-1)
        if (args.turn !== undefined) selected = result.turns.filter(turn => turn.number === args.turn)
        else if (args.full) selected = result.turns
        if (args.turn !== undefined && selected.length === 0) throw new Error(`unknown turn ${args.turn} of worker ${args.worker_id}`)
        const retrieve = `worker_result(worker_id="${args.worker_id}", full=true)`
        const used = usage.forWorker(args.worker_id)
        const turns = selected.map(turn => {
          const text = usageLine(used.get(turn.number) ?? NO_TURN_USAGE)
          const line = text ? { usage: text } : {}
          return args.full
            ? { ...turn, ...line }
            : {
                ...turn,
                ...line,
                ...(turn.diagnostics && {
                  diagnostics: {
                    ...turn.diagnostics,
                    toolSteps: turn.diagnostics.toolSteps.slice(-5),
                    warnings: turn.diagnostics.warnings.map(w => (w.length > 400 ? `${w.slice(0, 200)}…${w.slice(-199)}` : w)),
                  },
                }),
                input: clipped(turn.input, 4000, retrieve),
                output: clipped(turn.output, 4000, retrieve),
                error: clipped(turn.error, 4000, retrieve),
              }
        })
        const diff =
          result.diff && !args.full
            ? {
                ...result.diff,
                patch: clipped(result.diff.patch, 8000, retrieve),
                truncated: result.diff.truncated || result.diff.patch.length > 8000,
              }
            : result.diff
        const omitted = result.turns.length - selected.length
        return {
          ...result,
          worker: summarizeWorker(result.worker),
          turns,
          diff,
          omittedTurns: omitted ? `${omitted} turn(s) omitted; use turn=<number> or ${retrieve}` : null,
        }
      }),
  )
}
