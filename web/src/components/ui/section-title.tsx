import type { ReactNode } from 'react'

import { Text } from '@/components/ui/text'

export function SectionTitle({
  as = 'h2',
  className,
  children,
}: {
  as?: 'h2' | 'h3' | 'div' | 'span'
  className?: string
  children: ReactNode
}) {
  return (
    <Text as={as} size="xs" tone="muted" weight="semibold" className={className}>
      {children}
    </Text>
  )
}
