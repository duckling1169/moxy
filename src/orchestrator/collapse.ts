export function parseCollapse(output: string | null) {
  const match = output?.match(/^\[\[collapse:([^\]\r\n]+)\]\]/)
  const summary = match?.[1]?.trim()
  if (!output || !match || !summary) return { output, summary: null }
  return { output: output.slice(match[0].length).trimStart() || summary, summary }
}
