import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'

import { restartWaitText } from '../platform/restart.js'
import type { Restarter } from '../platform/restart.js'

export function registerRestartTool(
  server: McpServer,
  restart: Pick<Restarter, 'request'>,
  asToolResult: (work: () => unknown) => Promise<CallToolResult>,
): void {
  server.registerTool(
    'moxy_restart',
    { title: 'Restart Moxy', description: 'Restart Moxy once this reply and every worker turn have ended.' },
    () => asToolResult(async () => ({ status: 'restart pending', waitingFor: restartWaitText(await restart.request()) })),
  )
}
