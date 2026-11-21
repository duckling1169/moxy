import type { Token, Tokens } from 'marked'

export function hasCompleteClosingFence(raw: string): boolean {
  const open = raw.match(/^ {0,3}(`{3,}|~{3,})[^\r\n]*\r?\n/)
  if (!open?.[1]) return false
  const fenceChar = open[1][0]
  const fenceLength = open[1].length
  const trimmedEnd = raw.replace(/[\r\n]+$/, '')
  const lastNewline = trimmedEnd.lastIndexOf('\n')
  if (lastNewline === -1) return false
  const lastLine = trimmedEnd.slice(lastNewline + 1)
  return new RegExp(`^ {0,3}${fenceChar}{${fenceLength},}[ \\t]*$`).test(lastLine)
}

export function isCompleteMermaidCode(token: Token): token is Tokens.Code {
  if (token.type !== 'code') return false
  const code = token as Tokens.Code
  const lang = code.lang?.trim().toLowerCase().split(/\s+/)[0]
  return lang === 'mermaid' && code.text.trim().length > 0 && hasCompleteClosingFence(code.raw)
}
