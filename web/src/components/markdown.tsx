import DOMPurify from 'dompurify'
import { Marked, Renderer } from 'marked'
import type { Token } from 'marked'
import { lazy, Suspense, useMemo } from 'react'

import { isCompleteMermaidCode } from '@/lib/mermaid-fence'
import { cn } from '@/lib/utils'

const MermaidDiagram = lazy(() => import('@/components/mermaid-diagram'))

const baseRenderer = new Renderer()
const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    table(token) {
      return `<div class="markdown-table">${baseRenderer.table.call(this, token)}</div>`
    },
  },
})

const PROSE = cn(
  'min-w-0 break-words',
  '[&_:is(p,ul,ol,pre)]:mb-2 [&_:is(p,ul,ol,pre):last-child]:mb-0',
  '[&_:is(ul,ol)]:pl-5 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:my-0.5',
  '[&_a]:underline [&_a]:underline-offset-2',
  '[&_code]:rounded-md [&_code]:bg-accent [&_code]:px-1.25 [&_code]:py-px [&_code]:font-mono [&_code]:text-xs',
  '[&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:px-2.5 [&_pre]:py-2 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_:is(h1,h2,h3)]:mt-3 [&_:is(h1,h2,h3)]:mb-1 [&_:is(h1,h2,h3)]:font-semibold',
)

type Segment = { kind: 'html'; html: string } | { kind: 'mermaid'; source: string }

function parseSegments(text: string): Segment[] {
  const tokens = markdown.lexer(text)
  if (!tokens.some(isCompleteMermaidCode)) {
    return [{ kind: 'html', html: DOMPurify.sanitize(markdown.parser(tokens)) }]
  }

  const segments: Segment[] = []
  let buffer: Token[] = []

  const flush = () => {
    if (!buffer.length) return
    const list = Object.assign([...buffer], { links: tokens.links })
    segments.push({ kind: 'html', html: DOMPurify.sanitize(markdown.parser(list)) })
    buffer = []
  }

  for (const token of tokens) {
    if (isCompleteMermaidCode(token)) {
      flush()
      segments.push({ kind: 'mermaid', source: token.text })
    } else {
      buffer.push(token)
    }
  }
  flush()
  return segments
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const segments = useMemo(() => parseSegments(text), [text])
  if (segments.length === 1 && segments[0]?.kind === 'html') {
    return <div className={cn(PROSE, className)} dangerouslySetInnerHTML={{ __html: segments[0].html }} />
  }
  return (
    <div className={cn(PROSE, className)}>
      {segments.map((segment, index) =>
        segment.kind === 'mermaid' ? (
          <Suspense
            key={`mermaid-${index}`}
            fallback={
              <pre>
                <code>{segment.source}</code>
              </pre>
            }
          >
            <MermaidDiagram source={segment.source} />
          </Suspense>
        ) : (
          <div key={`html-${index}`} className="mb-2 last:mb-0" dangerouslySetInnerHTML={{ __html: segment.html }} />
        ),
      )}
    </div>
  )
}
