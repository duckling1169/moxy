import { ArrowUp, Loader2 } from 'lucide-react'
import { useId, useLayoutEffect, useRef } from 'react'
import type { ClipboardEvent, DragEvent, ReactNode, RefObject } from 'react'

import { ComposerMenuPopup } from '@/components/composer-menu'
import { Button } from '@/components/ui/button'
import type { useComposerMenu } from '@/hooks/use-composer-menu'
import { cn } from '@/lib/utils'

const MAX_TEXTAREA_HEIGHT = 200

function supportsFieldSizing(): boolean {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')
}

export function ComposerBox({
  value,
  onChange,
  onSend,
  onStop,
  canSend,
  running = false,
  sending = false,
  disabled = false,
  label,
  placeholder,
  suggestion = '',
  sendLabel = 'Send',
  stopLabel = 'Stop',
  leading,
  attachments,
  footer,
  onPaste,
  onDragOver,
  onDrop,
  testId,
  className,
  menu,
  inputRef,
}: {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop?: () => void
  canSend: boolean
  running?: boolean
  sending?: boolean
  disabled?: boolean
  label: string
  placeholder: string
  suggestion?: string
  sendLabel?: string
  stopLabel?: string
  leading?: ReactNode
  attachments?: ReactNode
  footer?: ReactNode
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void
  onDrop?: (event: DragEvent<HTMLDivElement>) => void
  testId?: string
  className?: string
  menu?: ReturnType<typeof useComposerMenu>
  inputRef?: RefObject<HTMLTextAreaElement | null>
}) {
  const fieldId = useId()
  const ownRef = useRef<HTMLTextAreaElement>(null)
  const textarea = inputRef ?? ownRef

  useLayoutEffect(() => {
    const element = textarea.current
    if (!element || supportsFieldSizing()) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`
  }, [value, textarea])

  const fillable = Boolean(suggestion) && value === '' && !disabled && !sending
  const showSend = !running || canSend || !onStop

  return (
    <div className={cn('relative', className)}>
      {menu?.open && <ComposerMenuPopup entries={menu.entries} active={menu.active} onPick={menu.pick} onHover={menu.onHover} />}
      <div
        className={cn(
          'cursor-text border border-control-border bg-popover p-1 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/50',
          'rounded-composer',
        )}
        data-testid={testId}
        onClick={event => {
          if (!(event.target as Element).closest('button')) textarea.current?.focus()
        }}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        {attachments}
        <div className="flex items-end gap-1">
          {leading}
          <label className="sr-only" htmlFor={fieldId}>
            {label}
          </label>
          <textarea
            ref={textarea}
            id={fieldId}
            rows={1}
            className={cn(
              'block max-h-50 min-h-10 w-full min-w-0 resize-none bg-transparent py-2 text-foreground outline-none field-sizing-content placeholder:text-faint max-md:text-base',
              !leading && 'pl-2.5',
            )}
            value={value}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={sending}
            onChange={event => {
              onChange(event.target.value)
              menu?.onCaret(event.target.value, event.target.selectionStart)
            }}
            onSelect={event => menu?.onCaret(event.currentTarget.value, event.currentTarget.selectionStart)}
            onFocus={menu?.onFocus}
            onBlur={menu?.onBlur}
            onPaste={onPaste}
            onKeyDown={event => {
              if (menu?.onKeyDown(event)) return
              if (event.key === 'Tab' && !event.shiftKey && fillable) {
                event.preventDefault()
                onChange(suggestion)
                return
              }
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (canSend && !disabled && !sending) onSend()
            }}
          />
          <div className="flex shrink-0 items-center gap-1 pr-1 pb-1 max-md:pb-0.5">
            {fillable && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 justify-center rounded-full border border-control-border p-0 text-base text-muted-foreground max-md:-m-1 max-md:size-11 max-md:border-0 max-md:bg-clip-content max-md:p-1"
                aria-label="Use suggestion"
                title="Use suggestion (Tab)"
                onClick={() => {
                  onChange(suggestion)
                  textarea.current?.focus()
                }}
              >
                ↵
              </Button>
            )}
            {!showSend && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 justify-center rounded-full bg-muted p-0 text-foreground hover:bg-border max-md:-m-1 max-md:size-11 max-md:bg-clip-content max-md:p-1 [&_svg]:size-4"
                aria-label={stopLabel}
                title={stopLabel}
                disabled={disabled}
                onClick={onStop}
              >
                <StopIcon />
              </Button>
            )}
            {showSend && (
              <Button
                variant="primary"
                size="icon"
                className="size-8 shrink-0 justify-center rounded-full p-0 max-md:-m-1 max-md:size-11 max-md:bg-clip-content max-md:p-1 [&_svg]:size-4"
                aria-label={sending ? 'Sending…' : sendLabel}
                title={sending ? 'Sending…' : sendLabel}
                disabled={disabled || sending || !canSend}
                onClick={onSend}
              >
                {sending ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <ArrowUp />}
              </Button>
            )}
          </div>
        </div>
      </div>
      {footer}
    </div>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="4" y="4" width="8" height="8" rx="2" fill="currentColor" />
    </svg>
  )
}
