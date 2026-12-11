import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { UsageStore } from '../usage/store.js'
import type { RotationRecord } from '../usage/store.js'
import type { OrchestratorState } from './store.js'

const BASELINE_SESSION_POLICY = { baselineMultiple: 4, contextRatio: 0.5 }
export const validTokens = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null

export const orchestratorSession = (epoch: number): string => `orchestrator:${epoch}`

type RotationObservation = Pick<RotationRecord, 'reason' | 'contextUsed' | 'contextUnit' | 'contextTokens' | 'threshold'>

function recordRotation(database: Database, state: OrchestratorState, event: RotationObservation): void {
  new UsageStore(database).recordRotation({
    role: 'orchestrator',
    engine: state.engine,
    sessionId: orchestratorSession(state.sessionEpoch),
    nextSessionId: orchestratorSession(state.sessionEpoch + 1),
    ...event,
  })
}

export function recordReset(database: Database, state: OrchestratorState, reason: string): void {
  recordRotation(database, state, {
    reason,
    contextUsed: state.contextTokens,
    contextUnit: state.contextTokens === null ? null : 'tokens',
    contextTokens: state.contextTokens,
  })
}

export function recordFullRotation(database: Database, state: OrchestratorState): void {
  const { contextUsed, contextLimit, contextTokens, baselineTokens } = state
  if (
    contextUsed !== null &&
    contextLimit !== null &&
    contextLimit > 0 &&
    contextUsed / contextLimit >= BASELINE_SESSION_POLICY.contextRatio
  ) {
    recordRotation(database, state, {
      reason: 'context_window',
      contextUsed,
      contextUnit: state.engine === 'claude' ? 'percent' : 'tokens',
      contextTokens,
      threshold: contextLimit * BASELINE_SESSION_POLICY.contextRatio,
    })
  } else if (baselineTokens !== null && contextTokens !== null) {
    recordRotation(database, state, {
      reason: 'baseline',
      contextUsed: contextTokens,
      contextUnit: 'tokens',
      contextTokens,
      threshold: baselineTokens * BASELINE_SESSION_POLICY.baselineMultiple,
    })
  } else {
    recordRotation(database, state, {
      reason: 'turn_limit',
      contextUsed: contextTokens,
      contextUnit: contextTokens === null ? null : 'tokens',
      contextTokens,
    })
  }
}

export function sessionFull(state: OrchestratorState, maxTurns: number): boolean {
  const { contextUsed, contextLimit, baselineTokens, contextTokens } = state
  const { baselineMultiple, contextRatio } = BASELINE_SESSION_POLICY
  if (contextUsed !== null && contextLimit !== null && contextLimit > 0 && contextUsed / contextLimit >= contextRatio) return true
  if (baselineTokens === null || contextTokens === null) return state.sessionTurns >= maxTurns
  return contextTokens >= baselineTokens * baselineMultiple
}

export function turnEpoch(database: Database, turnId: number): number | null {
  const row = database.prepare('SELECT session_epoch FROM orchestrator_turns WHERE id = ?').get(turnId) as Row | undefined
  return row ? Number(row.session_epoch) : null
}

export function resumeFallback(database: Database, state: OrchestratorState, turnId: number): void {
  const running = database.prepare("SELECT 1 FROM orchestrator_turns WHERE id = ? AND status = 'in_progress'").get(turnId)
  if (!running || turnEpoch(database, turnId) !== state.sessionEpoch) return
  recordReset(database, state, 'resume_fallback')
  database.prepare('UPDATE orchestrator SET native_session_id = NULL, session_epoch = session_epoch + 1 WHERE id = 1').run()
  database.prepare('UPDATE orchestrator_turns SET session_epoch = session_epoch + 1 WHERE id = ?').run(turnId)
}
