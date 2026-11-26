import { Marked } from 'marked'
import { describe, expect, it } from 'vitest'

import { markdownMath } from './markdown-math'

const markdown = new Marked(markdownMath)

describe('markdown math', () => {
  it.each([
    [String.raw`$x^2$`, false],
    [String.raw`\(x^2\)`, false],
    [String.raw`$$x^2$$`, true],
    [String.raw`\[x^2\]`, true],
  ] as const)('typesets %s with the expected display mode', (source, display) => {
    const html = markdown.parse(source, { async: false })
    expect(html).toContain('<msup>')
    expect(html.includes('display="block"')).toBe(display)
  })

  it('keeps the slope fractions, approximation, and inline text intact', () => {
    const source = String.raw`The slope is \(\text{slope} \approx 1.33\).
\[ m = \frac{y_2 - y_1}{x_2 - x_1} = \frac{6 - 2}{4 - 1} = \frac{4}{3} \approx 1.33 \]`
    const html = markdown.parse(source, { async: false })
    expect(html).toContain('<mtext>slope</mtext>')
    expect(html.match(/<mfrac>/g)).toHaveLength(3)
    expect(html).toContain('<msub>')
    expect(html.match(/<mo>≈<\/mo>/g)).toHaveLength(2)
  })

  it('supports aligned equations and recognizes saved bare bracket math', () => {
    const source = String.raw`Multiplying it out gives:
[
(4+0.01)^2=16+0.04+0.04+0.0001=16.0801.
]

$$
\begin{aligned}
a &= b \\
  &= c
\end{aligned}
$$`
    const html = markdown.parse(source, { async: false })
    expect(html.match(/display="block"/g)).toHaveLength(2)
    expect(html).toContain('<msup>')
    expect(html).toContain('<mtable')
  })

  it('preserves ordinary markdown, currency, escaped dollars and code', () => {
    const source = [
      String.raw`**Prices** are $5 and $10. Use \$x to escape a dollar and [see details](https://example.com).`,
      'Inline code: `$x^2$`',
      '',
      '```sh',
      String.raw`echo "$HOME" "\(x\)"`,
      '```',
      '',
      '[',
      'A plain bracketed note',
      ']',
    ].join('\n')
    const html = markdown.parse(source, { async: false })
    expect(html).not.toContain('<math')
    expect(html).toContain('<strong>Prices</strong> are $5 and $10.')
    expect(html).toContain('Use $x to escape a dollar')
    expect(html).toContain('<a href="https://example.com">see details</a>')
    expect(html).toContain('<code>$x^2$</code>')
    expect(html).toContain(String.raw`echo &quot;$HOME&quot; &quot;\(x\)&quot;`)
    expect(html).toContain('[\nA plain bracketed note\n]')
  })
})
