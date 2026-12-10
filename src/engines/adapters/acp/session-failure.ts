// Uses the typed session failure extension of codex-acp: https://github.com/agentclientprotocol/codex-acp

import type { ClientCapabilities } from '@agentclientprotocol/sdk'

import { airMeta, record } from './air-meta.js'

export const CODEX_CLIENT_CAPABILITIES: ClientCapabilities = {
  _meta: { jetbrains: { air: { version: 1, capabilities: ['sessionFailure'] } } },
}

const FALLBACK_FAILURE = 'Codex reported a failed turn'

export function sessionFailureError(meta: unknown): string | null {
  const failure = airMeta(meta)?.['sessionFailure']
  const details = record(failure)
  if (details?.['severity'] !== 'error') return null
  const text = [details['title'], details['message']].find((part): part is string => typeof part === 'string' && part.trim() !== '')
  return text?.trim() ?? FALLBACK_FAILURE
}
