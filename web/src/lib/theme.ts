import { useEffect } from 'react'

import { useStoredState } from '@/lib/stored'

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

export const ACCENTS = {
  default: 'var(--foreground)',
  blue: 'light-dark(#315fa8, #8bb2f4)',
  violet: 'light-dark(#7445a8, #bd9ae9)',
  teal: 'light-dark(#23776e, #6cc6b8)',
  amber: 'light-dark(#946215, #e8b968)',
  rose: 'light-dark(#a34061, #e897b1)',
}
export type Accent = keyof typeof ACCENTS

export function useAccent() {
  const [accent, setAccent] = useStoredState<Accent>(
    import.meta.env.MODE === 'sandbox' ? 'preview:accent' : 'accent',
    stored => (Object.keys(ACCENTS).find(value => value === stored) as Accent | undefined) ?? 'default',
  )
  useEffect(() => {
    if (accent === 'default') document.documentElement.style.removeProperty('--accent-choice')
    else document.documentElement.style.setProperty('--accent-choice', ACCENTS[accent])
  }, [accent])
  return [accent, setAccent] as const
}

const systemDark = matchMedia('(prefers-color-scheme: dark)')

export function useTheme() {
  const [theme, setTheme] = useStoredState<Theme>('theme', stored => THEMES.find(value => value === stored) ?? 'system')
  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && systemDark.matches))
    apply()
    systemDark.addEventListener('change', apply)
    return () => systemDark.removeEventListener('change', apply)
  }, [theme])
  return [theme, setTheme] as const
}
