import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

const badgeVariants = cva('inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-medium whitespace-nowrap inset-ring', {
  variants: {
    tone: {
      success: 'bg-success/10 text-success inset-ring-success/30',
      warning: 'bg-warning/10 text-warning inset-ring-warning/40',
      destructive: 'bg-destructive/10 text-destructive inset-ring-destructive/40',
    },
  },
  defaultVariants: { tone: 'success' },
})

export type BadgeProps = ComponentProps<'span'> & VariantProps<typeof badgeVariants>

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}
