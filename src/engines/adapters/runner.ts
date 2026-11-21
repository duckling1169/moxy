import type { Engine } from '../../contracts/engines.js'

export type McpEndpoint = { url: string; token: string }

export type OrchestratorTurnRequest = {
  engine: Engine
  model: string | null
  effort: string | null
  nativeSessionId: string | null
  sessionKey?: string
  cwd: string
  systemPrompt: string
  message: string
  freshContext?: string
  mcp: McpEndpoint
  timeoutMs: number
}

export type OrchestratorReply = {
  output: string
  error: string | null
  nativeSessionId: string | null
  context?: { used: number; limit: number }
  toolChars?: number
}

export interface OrchestratorRunner {
  run(request: OrchestratorTurnRequest): Promise<OrchestratorReply>
  stop(): Promise<void>
}

export const ORCHESTRATOR_DISALLOWED_CLAUDE_TOOLS = ['Agent', 'Task']
