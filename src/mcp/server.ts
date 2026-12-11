// Stateless Streamable HTTP handling follows the official MCP TypeScript SDK v1.x examples:
// https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/src/examples/server/simpleStatelessStreamableHttp.ts

import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'

import type { LearnService } from '../learn/service.js'
import { HttpError, listenOnLoopback, readJsonBody, refuseUnlessLocal, sendJson } from '../shared/http.js'
import type { LoopbackServer } from '../shared/http.js'
import { createLearnMcpServer, parseLearnMcpPath } from './learn-tools.js'
import { createOrchestratorMcpServer } from './tools.js'
import type { OrchestratorToolsDeps } from './tools.js'
import { createAuditMcpServer } from './audit-tools.js'

export const DEFAULT_MCP_PORT = 18797

export type McpServerOptions = {
  tools: OrchestratorToolsDeps
  learn?: LearnService
  token: string
  workerToken: string
  port: number
  version: string
}

export function startMcpServer(options: McpServerOptions): Promise<LoopbackServer> {
  return listenOnLoopback(options.port, async (req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    const learnScope = options.learn ? parseLearnMcpPath(pathname) : null
    const workerScope = pathname === '/mcp/audit'
    if (pathname !== '/mcp' && !learnScope && !workerScope) {
      sendJson(res, 404, { error: 'not found' })
      return
    }
    if (refuseUnlessLocal(req, res, workerScope ? options.workerToken : options.token)) return
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      sendJson(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null })
      return
    }
    let body: unknown
    try {
      body = await readJsonBody(req)
    } catch (error) {
      if (!(error instanceof HttpError)) throw error
      res.setHeader('Connection', 'close')
      req.resume()
      sendJson(res, error.status, { error: error.message })
      return
    }
    let server = createAuditMcpServer(options.tools.audit, options.version)
    if (!workerScope) {
      server =
        learnScope && options.learn
          ? createLearnMcpServer(options.learn, learnScope, options.version)
          : createOrchestratorMcpServer(options.tools, options.version)
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res, body)
  })
}
