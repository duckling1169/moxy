import katex from 'katex'
import type { MarkedExtension, Tokens } from 'marked'

const DISPLAY = /^(?:\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$)/
const LEGACY_DISPLAY = /^\[[ \t]*\n([\s\S]+?)\n {0,3}\][ \t]*(?=\n|$)/
const INLINE = /^(?:\\\((.+?)\\\)|\$(?![$\s])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?![\w$]))/

type MathToken = Tokens.Generic & { text: string; display: boolean }

function mathToken(type: string, match: RegExpExecArray | null, display: boolean): MathToken | undefined {
  if (!match) return
  const text = (match[1] ?? match[2])?.trim()
  if (text) return { type, raw: match[0], text, display }
}

function displayBlock(source: string): MathToken | undefined {
  const indent = /^ {0,3}/.exec(source)?.[0] ?? ''
  const body = source.slice(indent.length)
  const legacy = LEGACY_DISPLAY.exec(body)
  const match = legacy?.[1] && /\\[a-z]|[=^]/.test(legacy[1]) ? legacy : DISPLAY.exec(body)
  if (!match || !/^[ \t]*(?:\n|$)/.test(body.slice(match[0].length))) return
  const token = mathToken('displayMath', match, true)
  if (token) token.raw = indent + token.raw
  return token
}

function renderMath(token: Tokens.Generic): string {
  const { raw, text, display } = token as MathToken
  try {
    const html = katex.renderToString(text, { displayMode: display, output: 'htmlAndMathml', maxSize: 20, strict: 'ignore' })
    return display ? '<span class="markdown-math-display">' + html + '</span>' : html
  } catch (error) {
    if (!(error instanceof katex.ParseError)) throw error
    return raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  }
}

export const markdownMath: MarkedExtension = {
  extensions: [
    {
      name: 'displayMath',
      level: 'block',
      start(source) {
        const candidates = source.matchAll(/(?:^|\n)(?= {0,3}(?:\\\[|\$\$|\[[ \t]*\n))/g)
        for (const candidate of candidates) {
          const index = candidate.index + candidate[0].length
          if (displayBlock(source.slice(index))) return index
        }
      },
      tokenizer: displayBlock,
      renderer: renderMath,
    },
    {
      name: 'inlineMath',
      level: 'inline',
      start: source => source.search(/[$]|\\[([]/),
      tokenizer(source) {
        return mathToken('inlineMath', DISPLAY.exec(source), true) ?? mathToken('inlineMath', INLINE.exec(source), false)
      },
      renderer: renderMath,
    },
  ],
}
