import type { StopReason, TurnDiagnostics, WorkerStep } from '../../contracts/api.js'
import type { Engine } from '../../contracts/engines.js'
import type { TokenUsage } from '../../contracts/usage.js'

export type McpEndpoint = { url: string; token: string }

export type ContextUsage = { used: number; limit: number }

export type SessionUpdate = { kind: 'text'; text: string } | { kind: 'step'; step: WorkerStep } | { kind: 'usage'; usage: ContextUsage }

export type SessionOptions = {
  engine: Engine
  cwd: string
  model?: string | null
  effort?: string | null
  systemPrompt: string
  mcp?: McpEndpoint
  allowedTools?: readonly string[]
  builtInTools?: readonly string[]
  disallowedTools?: readonly string[]
  structuredReply?: boolean
  sessionKey?: string
  timeoutMs: number
}

export type TurnResult = {
  diagnostics?: TurnDiagnostics
  progress?: string[]
  stopReason: StopReason
  output: string
  error: string | null
  nativeSessionId: string | null
  context?: ContextUsage
  usage?: TokenUsage
}

export type InterruptOptions = { stepWaitMs: number }

export interface AdapterSession {
  readonly id: string | null
  readonly loaded: boolean
  prompt(text: string, onUpdate?: (update: SessionUpdate) => void): Promise<TurnResult>
  cancel(): Promise<void>
  interrupt?(options: InterruptOptions): Promise<void>
  latestStep?(): Promise<WorkerStep | null>
  close(): Promise<void>
}

export interface Adapter {
  newSession(options: SessionOptions): Promise<AdapterSession>
  loadSession(nativeSessionId: string, options: SessionOptions): Promise<AdapterSession>
  latestStep?(sessionKey: string, cwd: string): Promise<WorkerStep | null>
  reconcileSessions?(prefix: string): Promise<string[]>
  close?(): Promise<void>
}

export interface EngineAdapters {
  forEngine(engine: Engine): Adapter
  reconcileSessions(prefix: string): Promise<string[]>
  stop(): Promise<void>
}

export const ORCHESTRATOR_BUILT_IN_TOOLS = ['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'ToolSearch', 'WebSearch', 'WebFetch'] as const

export const ORCHESTRATOR_DISALLOWED_TOOLS = ['Agent', 'Task']
export const LEARN_ALLOWED_TOOLS = ['WebSearch', 'WebFetch', 'Read']
export const LEARN_DISALLOWED_TOOLS = [...ORCHESTRATOR_DISALLOWED_TOOLS, 'Bash', 'PowerShell', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit']
