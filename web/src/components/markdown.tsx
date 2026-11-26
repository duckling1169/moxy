import { lazy, Suspense } from 'react'

import { cn } from '@/lib/utils'

const MarkdownContent = lazy(() => import('@/components/markdown-content'))

export function Markdown({ text, className, onError }: { text: string; className?: string; onError?: (message: string) => void }) {
  return (
    <Suspense fallback={<div className={cn('min-w-0 whitespace-pre-wrap wrap-anywhere', className)}>{text}</div>}>
      <MarkdownContent text={text} className={className} onError={onError} />
    </Suspense>
  )
}
