import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import { MOXY_MCP_NAME } from '../contracts/mcp.js'
import { ENGINES } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import type { UsageAudit } from '../usage/audit.js'
import { asToolResult } from './tool-result.js'

export function registerAuditTools(server: McpServer, audit: UsageAudit): void {
  for (const kind of ['context', 'rotation'] as const) {
    server.registerTool(
      `${kind}_list`,
      {
        description: `List ${kind} measurements in insertion order, within [from, to). Token fields are counts, except rotation context_used, which is in context_unit (tokens or percent); context_tokens is the measured token context. Null means unreported.`,
        inputSchema: {
          from: z.iso.datetime({ offset: true }),
          to: z.iso.datetime({ offset: true }),
          engine: z.enum(ENGINES as [Engine, ...Engine[]]).optional(),
          role: z.enum(['worker', 'orchestrator']).optional(),
          session: z.string().min(1).max(128).optional(),
          after: z.number().int().nonnegative().optional(),
          limit: z.number().int().min(1).max(100).optional(),
        },
        annotations: { readOnlyHint: true },
      },
      args =>
        asToolResult(() => {
          const from = new Date(args.from).toISOString()
          const to = new Date(args.to).toISOString()
          if (from >= to) throw new Error('from must precede to')
          return audit.list(kind, { ...args, from, to, after: args.after ?? 0, limit: args.limit ?? 50 })
        }),
    )
  }
}

export function createAuditMcpServer(audit: UsageAudit, version: string): McpServer {
  const server = new McpServer({ name: MOXY_MCP_NAME, version })
  registerAuditTools(server, audit)
  return server
}
