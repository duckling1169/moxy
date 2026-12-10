// Reads the typed `_meta.jetbrains.air` extension of codex-acp: https://github.com/agentclientprotocol/codex-acp

export function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export function airMeta(meta: unknown): Record<string, unknown> | null {
  return record(record(record(meta)?.['jetbrains'])?.['air'])
}
