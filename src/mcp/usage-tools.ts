import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import { usageLine } from '../usage/format.js'
import type { UsageStore } from '../usage/store.js'

const DEFAULT_DAYS = 7

function instant(text: string, name: string): string {
  const time = Date.parse(text)
  if (Number.isNaN(time)) throw new Error(`${name} is not a date`)
  return new Date(time).toISOString()
}

export function registerUsageTools(
  server: McpServer,
  usage: UsageStore,
  asToolResult: (work: () => unknown) => Promise<CallToolResult>,
): void {
  server.registerTool(
    'usage_list',
    {
      title: 'List token usage',
      description: 'Token totals by engine and role for turns started in [from, to). Defaults to the last 7 days. null means not reported.',
      inputSchema: { from: z.string().optional().describe('ISO date or time'), to: z.string().optional().describe('ISO date or time') },
      annotations: { readOnlyHint: true },
    },
    args =>
      asToolResult(() => {
        const to = args.to ? instant(args.to, 'to') : new Date().toISOString()
        const from = args.from ? instant(args.from, 'from') : new Date(Date.parse(to) - DEFAULT_DAYS * 86_400_000).toISOString()
        const totals = usage.totals({ from, to })
        return { from, to, totals: totals.map(total => ({ ...total, line: usageLine(total) })) }
      }),
  )
}
