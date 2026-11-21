import { describe, expect, it } from 'vitest'

import { cssColorToHex, formatMermaidError } from './mermaid'
import { hasCompleteClosingFence } from './mermaid-fence'

describe('mermaid helpers', () => {
  it('converts CSS hex, rgb, rgba, and srgb colors to hex', () => {
    expect(cssColorToHex('#4ADE80', '#000000')).toBe('#4ade80')
    expect(cssColorToHex('#0a0', '#000000')).toBe('#00aa00')
    expect(cssColorToHex('rgb(237, 237, 237)', '#000000')).toBe('#ededed')
    expect(cssColorToHex('rgba(10, 10, 10, 0.9)', '#ffffff')).toBe('#0a0a0a')
    expect(cssColorToHex('color(srgb 0.2902 0.8706 0.502)', '#000000')).toBe('#4ade80')
    expect(cssColorToHex('invalid', '#123456')).toBe('#123456')
  })

  it('detects complete fenced code blocks and ignores unclosed streaming blocks', () => {
    expect(hasCompleteClosingFence('```mermaid\nflowchart LR\n  A --> B\n```\n')).toBe(true)
    expect(hasCompleteClosingFence('~~~mermaid\npie\n  "A" : 1\n~~~')).toBe(true)
    expect(hasCompleteClosingFence('```mermaid\nflowchart LR\n  A --> B')).toBe(false)
    expect(hasCompleteClosingFence('```mermaid\nflowchart LR\n  A --> B\n``')).toBe(false)
    expect(hasCompleteClosingFence('```mermaid')).toBe(false)
  })

  it('formats mermaid errors as a single concise line', () => {
    expect(formatMermaidError(new Error('Syntax error in text\nmermaid version 12.3.0'))).toBe('Syntax error in text')
    expect(formatMermaidError(null)).toBe('Could not render diagram.')
    expect(formatMermaidError('x'.repeat(200))).toHaveLength(140)
  })
})
