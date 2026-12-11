import { nextFence } from './progress.js'

const SUGGEST_LINE = /^\[\[suggest:[^\]\r\n]*\]\]$/

function markers(lines: string[]) {
  let fence = ''
  const found: { index: number; line: string }[] = []
  for (const [index, line] of lines.entries()) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)
    if (marker) fence = nextFence(fence, marker[1] ?? '')
    else if (!fence && (line === '[[details]]' || line === '[[/details]]' || SUGGEST_LINE.test(line))) found.push({ index, line })
  }
  return found
}

function findBlock(lines: string[]) {
  const found = markers(lines)
  const tags = found.filter(item => !SUGGEST_LINE.test(item.line))
  const [open, close] = tags
  if (open?.line !== '[[details]]' || tags.length > 2) return null
  if (close) return close.line === '[[/details]]' ? { start: open.index, end: close.index } : null
  const suggest = found.find(item => item.index > open.index)
  return { start: open.index, end: suggest?.index ?? lines.length }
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
