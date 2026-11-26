import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function CopyButton({
  text,
  label = 'Copy',
  onError,
  className,
}: {
  text: string
  label?: string
  onError?: (message: string) => void
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const copy = () => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true)
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => setCopied(false), 1200)
      })
      .catch(() => {
        onError?.('Could not copy to clipboard.')
      })
  }

  return (
    <Button
      variant="icon"
      size="icon"
      className={cn('size-6 shrink-0 justify-center p-0 max-md:-m-1 max-md:size-11 [&_svg]:size-3.5', className)}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      onClick={copy}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  )
}
