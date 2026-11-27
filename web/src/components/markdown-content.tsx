import DOMPurify from 'dompurify'
import 'katex/dist/katex.min.css'
import { Marked, Renderer } from 'marked'
import type { Token, Tokens } from 'marked'
import { lazy, Suspense, useMemo } from 'react'

import { CopyButton } from '@/components/ui/copy-button'
import { Text } from '@/components/ui/text'
import { isCompleteMermaidCode } from '@/lib/mermaid-fence'
import { markdownMath } from '@/lib/markdown-math'
import { cn } from '@/lib/utils'

const MermaidDiagram = lazy(() => import('@/components/mermaid-diagram'))

const baseRenderer = new Renderer()
const markdown = new Marked(markdownMath, {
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
  '[&_:is(p,ul,ol,pre,blockquote)]:mb-2 [&_:is(p,ul,ol,pre,blockquote):last-child]:mb-0',
  '[&_:is(ul,ol)]:pl-5 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:my-0.5',
  '[&_a]:text-muted-foreground [&_a]:underline-offset-2 [&_a]:hover:text-foreground [&_a]:hover:underline',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground',
  '[&_hr]:my-3 [&_hr]:border-border',
  '[&_code]:rounded-md [&_code]:bg-accent [&_code]:px-1.25 [&_code]:py-px [&_code]:font-mono [&_code]:text-xs',
  '[&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:bg-card [&_pre]:px-2.5 [&_pre]:py-2 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_:is(h1,h2)]:mt-4 [&_:is(h1,h2)]:mb-1.5 [&_:is(h1,h2)]:text-base [&_:is(h1,h2)]:font-semibold',
  '[&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold',
)

type Segment = { kind: 'html'; html: string } | { kind: 'mermaid'; source: string } | { kind: 'code'; code: string; lang: string }

function isCodeBlock(token: Token): token is Tokens.Code {
  return token.type === 'code'
}

function parseSegments(text: string): Segment[] {
  const tokens = markdown.lexer(text)
  if (!tokens.some(token => isCompleteMermaidCode(token) || isCodeBlock(token))) {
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
    } else if (isCodeBlock(token)) {
      flush()
      segments.push({ kind: 'code', code: token.text, lang: token.lang?.trim() ?? '' })
    } else {
      buffer.push(token)
    }
  }
  flush()
  return segments
}

export default function MarkdownContent({
  text,
  className,
  onError,
}: {
  text: string
  className?: string
  onError?: (message: string) => void
}) {
  const segments = useMemo(() => parseSegments(text), [text])
  if (segments.length === 1 && segments[0]?.kind === 'html') {
    return <div className={cn(PROSE, className)} dangerouslySetInnerHTML={{ __html: segments[0].html }} />
  }
  return (
    <div className={cn(PROSE, className)}>
      {segments.map((segment, index) => {
        if (segment.kind === 'mermaid') {
          return (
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
          )
        }
        if (segment.kind === 'code') {
          return <CodeBlock key={`code-${index}`} code={segment.code} lang={segment.lang} onError={onError} />
        }
        return <div key={`html-${index}`} className="mb-2 last:mb-0" dangerouslySetInnerHTML={{ __html: segment.html }} />
      })}
    </div>
  )
}

function CodeBlock({ code, lang, onError }: { code: string; lang: string; onError?: (message: string) => void }) {
  return (
    <div className="mb-2 overflow-hidden rounded-md border bg-card last:mb-0">
      <div className="flex items-center justify-between gap-2 border-b px-2.5 py-1">
        <Text size="2xs" tone="faint" mono>
          {lang || 'code'}
        </Text>
        <CopyButton text={code} label="Copy code" onError={onError} />
      </div>
      <pre className="m-0! overflow-x-auto border-0! bg-transparent! px-2.5 py-2">
        <code>{code}</code>
      </pre>
    </div>
  )
}
