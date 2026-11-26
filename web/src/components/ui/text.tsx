import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import type { ComponentPropsWithoutRef, ElementType } from 'react'

import { cn } from '@/lib/utils'

const textVariants = cva('', {
  variants: {
    size: {
      '2xs': 'text-2xs',
      xs: 'text-xs',
      sm: 'text-sm',
      base: 'text-base',
    },
    tone: {
      default: 'text-foreground',
      muted: 'text-muted-foreground',
      faint: 'text-faint',
      success: 'text-success',
      warning: 'text-warning',
      destructive: 'text-destructive',
      added: 'text-added',
      removed: 'text-removed',
    },
    weight: {
      normal: 'font-normal',
      medium: 'font-medium',
      semibold: 'font-semibold',
    },
    mono: {
      false: '',
      true: 'font-mono',
    },
  },
  defaultVariants: {
    size: 'sm',
    tone: 'default',
    weight: 'normal',
    mono: false,
  },
})

type TextElement = 'span' | 'p' | 'div' | 'h1' | 'h2' | 'h3' | 'label' | 'time'

export type TextProps<T extends TextElement = 'span'> = {
  as?: T
} & VariantProps<typeof textVariants> &
  Omit<ComponentPropsWithoutRef<T>, 'as'>

export function Text<T extends TextElement = 'span'>({ as, size, tone, weight, mono, className, ...props }: TextProps<T>) {
  const Component = (as ?? 'span') as ElementType
  return <Component className={cn(textVariants({ size, tone, weight, mono }), className)} {...props} />
}
