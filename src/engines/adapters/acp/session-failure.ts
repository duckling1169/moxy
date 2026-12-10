// Uses the typed session failure extension of codex-acp: https://github.com/agentclientprotocol/codex-acp

import type { ClientCapabilities, StopReason } from '@agentclientprotocol/sdk'

import { airMeta, record } from './air-meta.js'

export const CODEX_CLIENT_CAPABILITIES: ClientCapabilities = {
  _meta: { jetbrains: { air: { version: 1, capabilities: ['sessionFailure'] } } },
}

const FALLBACK_FAILURE = 'Codex reported a failed turn'

export function sessionFailure(meta: unknown): { severity: string; title: string } | null {
  const failure = airMeta(meta)?.['sessionFailure']
  const details = record(failure)
  if (typeof details?.['severity'] !== 'string') return null
  const text = [details['title'], details['message']].find((part): part is string => typeof part === 'string' && part.trim() !== '')
  return { severity: details['severity'], title: text?.trim() ?? FALLBACK_FAILURE }
}

export function stopError(reason: StopReason): string | null {
  const errors: Record<StopReason, string | null> = {
    end_turn: null,
    cancelled: 'stopped',
    refusal: 'the model refused to continue',
    max_tokens: 'the reply reached its token limit',
    max_turn_requests: 'the turn reached its limit of model requests',
  }
  return errors[reason]
}
