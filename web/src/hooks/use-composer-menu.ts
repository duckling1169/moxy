import { useEffect, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'

import type { ComposerMenu, Mention } from '@contracts/mentions'
import { api } from '@/lib/api'
import { applyEntry, findTrigger, isAbsoluteQuery, menuEntries } from '@/lib/composer-menu'
import type { MenuEntry } from '@/lib/composer-menu'

export function useComposerMenu({
  enabled,
  text,
  onText,
  onMention,
  inputRef,
}: {
  enabled: boolean
  text: string
  onText: (text: string) => void
  onMention: (mention: Mention) => void
  inputRef: RefObject<HTMLTextAreaElement | null>
}) {
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [navigation, setNavigation] = useState({ key: '', index: 0 })
  const [menu, setMenu] = useState<ComposerMenu | null>(null)
  const trigger = enabled && focused ? findTrigger(text, caret) : null
  const path = trigger?.char === '@' && isAbsoluteQuery(trigger.query) ? trigger.query : ''
  const wanted = trigger ? path : null
  const entries = menuEntries(trigger, menu)
  const open = trigger !== null && dismissed !== trigger.start && entries.length > 0
  const key = trigger ? `${trigger.char}${trigger.start}${trigger.query}` : ''
  const active = navigation.key === key ? Math.min(navigation.index, entries.length - 1) : 0

  useEffect(() => {
    if (wanted === null) return
    const controller = new AbortController()
    api.menu(wanted, controller.signal).then(setMenu, () => undefined)
    return () => controller.abort()
  }, [wanted])

  const pick = (entry: MenuEntry) => {
    if (!trigger) return
    const next = applyEntry({ text, trigger, caret })
    onMention(entry.type === 'skill' ? { kind: 'skill', id: entry.name, label: `/${entry.name}` } : entry.mention)
    onText(next.text)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.setSelectionRange(next.caret, next.caret)
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || event.nativeEvent.isComposing) return false
    const entry = entries[active]
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : entries.length - 1
      setNavigation({ key, index: (active + step) % entries.length })
    } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && entry) pick(entry)
    else if (event.key === 'Escape') setDismissed(trigger.start)
    else return false
    event.preventDefault()
    return true
  }

  return {
    open,
    entries,
    active,
    pick,
    onKeyDown,
    onHover: (index: number) => setNavigation({ key, index }),
    onCaret: (value: string, position: number) => {
      setCaret(position)
      if (!findTrigger(value, position)) setDismissed(null)
    },
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  }
}
