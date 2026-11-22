import { useEffect, useLayoutEffect } from 'react'

import { useStoredState } from '@/hooks/use-stored-state'

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

export const ACCENTS = {
  green: 'var(--accent-green)',
  default: 'var(--accent-monochrome)',
  blue: 'var(--accent-blue)',
  violet: 'var(--accent-violet)',
  teal: 'var(--accent-teal)',
  amber: 'var(--accent-amber)',
  rose: 'var(--accent-rose)',
}
export type Accent = keyof typeof ACCENTS

export function useAccent() {
  const [accent, setAccent] = useStoredState<Accent>(
    import.meta.env.MODE === 'sandbox' ? 'preview:accent' : 'accent',
    stored => (Object.keys(ACCENTS).find(value => value === stored) as Accent | undefined) ?? 'green',
  )
  useEffect(() => {
    document.documentElement.style.setProperty('--accent-choice', ACCENTS[accent])
  }, [accent])
  return [accent, setAccent] as const
}

const systemDark = matchMedia('(prefers-color-scheme: dark)')

export function useTheme(defaultDark = false) {
  const fallback: Theme = defaultDark ? 'dark' : 'system'
  const [theme, setTheme] = useStoredState<Theme>(
    import.meta.env.MODE === 'sandbox' ? 'preview:theme' : 'theme',
    stored => THEMES.find(value => value === stored) ?? fallback,
  )
  useLayoutEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && systemDark.matches)
      document.documentElement.classList.toggle('dark', dark)
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0a0a' : '#ffffff')
    }
    apply()
    systemDark.addEventListener('change', apply)
    return () => systemDark.removeEventListener('change', apply)
  }, [theme])
  return [theme, setTheme] as const
}
