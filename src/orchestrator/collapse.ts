import { cleanProgress } from '../contracts/progress.js'

export function parseCollapse(output: string | null) {
  const match = output?.match(/^\[\[collapse:([^\]\r\n]+)\]\]/)
  const summary = match?.[1]?.trim()
  if (output && match && summary) return { output: output.slice(match[0].length).trimStart() || summary, summary }
  return { output: output ? cleanProgress(output) : output, summary: null }
}
