import { useState } from 'react'

export function useComposerDraft(scope: string) {
  const key = `moxy:draft:${scope}`
  const read = () => {
    try {
      return sessionStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  }
  const [draft, setDraft] = useState(() => ({ key, text: read() }))
  if (draft.key !== key) setDraft({ key, text: read() })
  const update = (text: string) => {
    setDraft({ key, text })
    try {
      if (text) sessionStorage.setItem(key, text)
      else sessionStorage.removeItem(key)
    } catch {
      return
    }
  }
  return [draft.text, update] as const
}
