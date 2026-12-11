import { useEffect, useState } from 'react'

type Attachment = { id: number; file: File }

function historyState() {
  return history.state as Record<string, unknown> | null
}

export function useDraftFiles(scope: string) {
  const key = `moxy:files:${scope}`
  const [files, setFiles] = useState<Attachment[]>(() => (historyState()?.[key] as Attachment[] | undefined) ?? [])
  useEffect(() => {
    const save = () => {
      if (files.length) history.replaceState({ ...historyState(), [key]: files }, '')
    }
    if (historyState()?.[key]) {
      history.replaceState({ ...historyState(), [key]: undefined }, '')
    }
    window.addEventListener('moxy-build-reload', save)
    return () => window.removeEventListener('moxy-build-reload', save)
  }, [key, files])
  return [files, setFiles] as const
}
