import { memo, useEffect, useState, useSyncExternalStore } from 'react'

import { Text } from '@/components/ui/text'
import { getCachedMermaid, getThemeKey, renderMermaid, subscribeThemeKey } from '@/lib/mermaid'
import type { MermaidResult } from '@/lib/mermaid'

const SERVER_THEME_KEY = 'dark:'

const MermaidDiagram = memo(function MermaidDiagram({ source }: { source: string }) {
  const themeKey = useSyncExternalStore(subscribeThemeKey, getThemeKey, () => SERVER_THEME_KEY)
  const cached = getCachedMermaid(source, themeKey)
  const key = `${themeKey}\0${source}`
  const [rendered, setRendered] = useState<{ key: string; result: MermaidResult } | null>(null)
  const result = cached ?? (rendered?.key === key ? rendered.result : null)

  useEffect(() => {
    if (cached) return
    let active = true
    void renderMermaid(source, themeKey).then(next => {
      if (active) setRendered({ key, result: next })
    })
    return () => {
      active = false
    }
  }, [cached, key, source, themeKey])

  if (result?.ok) {
    return <div className="markdown-mermaid" data-testid="mermaid-diagram" dangerouslySetInnerHTML={{ __html: result.svg }} />
  }

  if (result) {
    return (
      <div className="mb-2 last:mb-0" data-testid="mermaid-error">
        <pre>
          <code>{source}</code>
        </pre>
        <Text as="p" size="xs" tone="muted" role="status">
          Mermaid syntax error: {result.error}
        </Text>
      </div>
    )
  }

  return (
    <pre>
      <code>{source}</code>
    </pre>
  )
})

export default MermaidDiagram
