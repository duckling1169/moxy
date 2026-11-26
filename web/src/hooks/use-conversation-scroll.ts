import { useLayoutEffect, useRef } from 'react'
import type { UIEvent } from 'react'

import type { Message } from '@contracts/api'
import { messageKey } from '@contracts/state-delta'

export type ConversationPaging = { hasOlder: boolean; loading: boolean; loadOlder: () => void }

export function useConversationScroll(entries: readonly Message[], paging?: ConversationPaging, offline = false) {
  const stream = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const measuredSize = useRef({ width: 0, height: 0 })
  const anchor = useRef<{ firstKey: string | null; scrollHeight: number }>({ firstKey: null, scrollHeight: 0 })

  useLayoutEffect(() => {
    const element = stream.current
    if (!element) return
    const nextFirstKey = entries[0] ? messageKey(entries[0]) : null
    const prev = anchor.current
    const prepended =
      prev.firstKey !== null &&
      nextFirstKey !== null &&
      prev.firstKey !== nextFirstKey &&
      entries.some(entry => messageKey(entry) === prev.firstKey)
    if (prepended) {
      const delta = element.scrollHeight - prev.scrollHeight
      if (delta > 0) element.scrollTop += delta
    } else if (pinned.current) {
      element.scrollTop = element.scrollHeight
    }
    anchor.current = { firstKey: nextFirstKey, scrollHeight: element.scrollHeight }
  }, [entries])

  useLayoutEffect(() => {
    const element = stream.current
    if (!element) return
    let visible = false
    const observer = new ResizeObserver(() => {
      const nextVisible = element.clientHeight > 0 && element.clientWidth > 0
      measuredSize.current = { width: element.clientWidth, height: element.clientHeight }
      if (nextVisible && (!visible || pinned.current)) {
        pinned.current = true
        element.scrollTop = element.scrollHeight
      }
      visible = nextVisible
    })
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    return () => observer.disconnect()
  }, [])

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget
    if (element.clientHeight !== measuredSize.current.height || element.clientWidth !== measuredSize.current.width) return
    anchor.current.scrollHeight = element.scrollHeight
    pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40
    if (paging?.hasOlder && !paging.loading && !offline && element.scrollTop < 120) paging.loadOlder()
  }

  return { stream, onScroll }
}
