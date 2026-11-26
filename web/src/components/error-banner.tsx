import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'

export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div
      className="flex flex-none items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
      role="alert"
    >
      <span className="min-w-0 flex-1 whitespace-pre-wrap">{message}</span>
      <Button
        variant="icon"
        size="icon"
        className="size-7 shrink-0 justify-center p-0 text-destructive hover:bg-destructive/15 hover:text-destructive max-md:size-9 [&_svg]:size-3.5"
        aria-label="Dismiss error"
        onClick={onDismiss}
      >
        <X />
      </Button>
    </div>
  )
}
