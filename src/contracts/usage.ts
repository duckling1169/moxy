export type TokenUsage = {
  calls: number | null
  input: number | null
  cacheRead: number | null
  cacheWrite: number | null
  output: number | null
}

export type TurnUsage = TokenUsage & { contextUsed: number | null; contextSize: number | null }

export type UsageRole = 'orchestrator' | 'worker'

export const NO_TOKEN_USAGE: TokenUsage = { calls: null, input: null, cacheRead: null, cacheWrite: null, output: null }

export const NO_TURN_USAGE: TurnUsage = { ...NO_TOKEN_USAGE, contextUsed: null, contextSize: null }
