import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'

import { errorText } from '../shared/errors.js'

export function clipped(text: string | null, limit: number, retrieve: string): string | null {
  if (text === null || text.length <= limit) return text
  return `${text.slice(0, limit)}\n[${text.length - limit} characters omitted; ${retrieve}]`
}

export async function asToolResult(work: () => unknown): Promise<CallToolResult> {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await work(), null, 2) }] }
  } catch (error) {
    return { content: [{ type: 'text', text: errorText(error) }], isError: true }
  }
}
