import { nextFence } from './progress.js'

function findBlock(lines: string[]) {
  let fence = ''
  let start = -1
  let end = -1
  for (const [index, line] of lines.entries()) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)
    if (marker) {
      fence = nextFence(fence, marker[1] ?? '')
      continue
    }
    if (fence) continue
    if (line !== '[[details]]' && line !== '[[/details]]') continue
    if (line === '[[details]]' && start === -1) start = index
    else if (line === '[[/details]]' && start >= 0 && end === -1) end = index
    else return null
  }
  return start < 0 || end < start ? null : { start, end }
}

export function splitDetails(output: string) {
  const lines = output.trimEnd().split(/\r?\n/)
  const block = findBlock(lines)
  if (!block) return { main: output, details: null }
  const { start, end } = block
  const before = lines.slice(0, start).join('\n').trimEnd()
  const after = lines
    .slice(end + 1)
    .join('\n')
    .trim()
  const main = [before, after].filter(Boolean).join('\n\n')
  const details = lines
    .slice(start + 1, end)
    .join('\n')
    .trim()
  return after ? { main, details, before, after } : { main, details }
}
