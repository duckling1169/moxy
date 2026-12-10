import { nextFence } from '../contracts/progress.js'

const MAX_SUGGESTION_LENGTH = 80

export function parseSuggest(output: string | null) {
  if (!output) return { output, suggestion: null }
  let fence = ''
  let suggestion: string | null = null
  const kept = output.split('\n').filter(line => {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)
    if (marker) {
      fence = nextFence(fence, marker[1] ?? '')
      return true
    }
    const match = fence ? null : line.match(/^\[\[suggest:([^\]\r\n]*)\]\]\r?$/)
    if (!match) return true
    const text = (match[1] ?? '').trim().slice(0, MAX_SUGGESTION_LENGTH).trim()
    suggestion = text || null
    return false
  })
  return { output: kept.join('\n').trimEnd(), suggestion }
}
