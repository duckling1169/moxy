import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex cursor-pointer items-center gap-1.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-transparent disabled:opacity-45',
  {
    variants: {
      variant: {
        ghost: 'hover:bg-accent',
        outline: 'border bg-popover text-xs hover:bg-accent',
        link: 'underline underline-offset-2 hover:bg-transparent',
        text: 'font-medium text-muted-foreground hover:bg-transparent hover:text-foreground',
        icon: 'text-faint hover:bg-accent hover:text-foreground',
        row: 'w-full gap-2.5 hover:bg-accent',
        tab: 'flex-col justify-center gap-0.5 rounded-none text-2xs text-faint hover:bg-transparent [&_svg]:size-5',
      },
      size: {
        default: 'min-h-7 px-2 py-1 max-md:min-h-9',
        sm: 'min-h-7 px-2.5 py-1 max-md:min-h-9',
        xs: 'min-h-6.5 gap-1 px-1.5 py-0.75 text-xs',
        inline: 'min-h-0 p-0 text-xs',
        icon: 'min-h-0 p-0.75',
        iconLg: 'size-10 shrink-0 justify-center p-0',
        row: 'min-h-7.5 px-2 py-1.25 max-md:min-h-11',
        tab: 'min-h-12 px-2 py-1',
      },
      tone: {
        default: '',
        failed:
          'bg-destructive/5 inset-ring inset-ring-destructive hover:bg-destructive/5 dark:bg-destructive/8 dark:hover:bg-destructive/8',
        cancelled: 'bg-faint/6 inset-ring inset-ring-faint hover:bg-faint/6 dark:bg-faint/8 dark:hover:bg-faint/8',
      },
    },
    defaultVariants: {
      variant: 'ghost',
      size: 'default',
      tone: 'default',
    },
  },
)

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>

export function Button({ className, variant, size, tone, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size, tone }), className)} {...props} />
}
