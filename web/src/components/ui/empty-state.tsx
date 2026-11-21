import type { ReactNode } from 'react'

import { Text } from '@/components/ui/text'
import { cn } from '@/lib/utils'

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title?: string
  description: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {title && (
        <Text as="p" size="sm" weight="medium">
          {title}
        </Text>
      )}
      <Text as="p" size="xs" tone="faint">
        {description}
      </Text>
      {action && <div className="pt-1">{action}</div>}
    </div>
  )
}
