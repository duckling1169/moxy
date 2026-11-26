import { ArrowLeft, X } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { cn } from '@/lib/utils'

export function PanelHeader({
  title,
  as = 'h2',
  titleClassName,
  onBack,
  backLabel = 'Back',
  backMobileOnly = false,
  onClose,
  closeLabel = 'Close',
  closeDesktopOnly = false,
  trailing,
  children,
  className,
}: {
  title: string
  as?: 'h1' | 'h2'
  titleClassName?: string
  onBack?: () => void
  backLabel?: string
  backMobileOnly?: boolean
  onClose?: () => void
  closeLabel?: string
  closeDesktopOnly?: boolean
  trailing?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex shrink-0 flex-col gap-1 border-b py-2.5 pr-3 pl-4', className)}>
      <div className="flex min-h-7 items-start gap-1.5 max-md:min-h-9">
        {onBack && (
          <Button
            variant="icon"
            size="icon"
            className={cn(
              '-ml-1.5 size-7 shrink-0 justify-center p-0 max-md:-my-1 max-md:-ml-2.5 max-md:size-11 [&_svg]:size-4',
              backMobileOnly && 'md:hidden',
            )}
            aria-label={backLabel}
            title={backLabel}
            onClick={onBack}
          >
            <ArrowLeft />
          </Button>
        )}
        <Text
          as={as}
          size="base"
          weight="semibold"
          title={title || undefined}
          className={cn('min-w-0 flex-1 py-0.5 leading-snug text-balance max-md:py-1.5', titleClassName)}
        >
          {title}
        </Text>
        {trailing}
        {onClose && (
          <Button
            variant="icon"
            size="icon"
            className={cn('size-7 shrink-0 justify-center p-0 max-md:size-9 [&_svg]:size-4', closeDesktopOnly && 'max-md:hidden')}
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            <X />
          </Button>
        )}
      </div>
      {children}
    </div>
  )
}
