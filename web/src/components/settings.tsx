import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Snapshot } from '@contracts/api'
import type { Side } from '@/components/header'
import { NotificationSettings } from '@/components/notifications'
import { Segmented } from '@/components/ui/segmented'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { errorText, field, note, outlineButton, settingHeading, settingRow } from '@/lib/styles'
import { ACCENTS, THEMES } from '@/lib/theme'
import type { Accent, Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const THEME_LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' }
const SIDE_LABELS: Record<Side, string> = { left: 'Left', right: 'Right' }

export function Settings({
  className,
  snapshot,
  offline,
  theme: [theme, setTheme],
  accent: [accent, setAccent],
  side: [side, setSide],
}: {
  className: string
  snapshot: Snapshot
  offline: boolean
  theme: readonly [Theme, (theme: Theme) => void]
  accent: readonly [Accent, (accent: Accent) => void]
  side: readonly [Side, (side: Side) => void]
}) {
  const [minutes, setMinutes] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await api.settings({ limitsRefreshMinutes: Number(minutes ?? snapshot.settings.limitsRefreshMinutes) })
      setMinutes(null)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className={cn('flex-1 flex-col overflow-auto bg-background px-4 py-4.5', className)} aria-label="Settings">
      <div className="mx-auto flex w-full max-w-140 flex-col gap-4.5">
        <NotificationSettings offline={offline} />
        <div>
          <h2 className={settingHeading}>Limits refresh</h2>
          <div className={settingRow}>
            <label className="flex-1" htmlFor="limits-minutes">
              Every (minutes)
            </label>
            <input
              id="limits-minutes"
              className={cn(field, 'w-17.5 px-1.5 py-1')}
              type="number"
              min="0"
              step="1"
              max="1440"
              value={minutes ?? snapshot.settings.limitsRefreshMinutes}
              disabled={offline || saving}
              onChange={event => setMinutes(event.target.value)}
              aria-label="Limits refresh minutes"
            />
            <button
              className={outlineButton}
              type="button"
              disabled={
                offline || saving || minutes === '' || !Number.isInteger(Number(minutes)) || Number(minutes) < 0 || Number(minutes) > 1440
              }
              onClick={() => void save()}
            >
              Save limits timer
            </button>
          </div>
          <p className={note}>
            {snapshot.settings.limitsRefreshMinutes === 0
              ? 'Automatic refresh is off.'
              : `Refreshes every ${snapshot.settings.limitsRefreshMinutes} minutes.`}{' '}
            Each Claude refresh uses one small Haiku turn. Set 0 to turn automatic refresh off.
          </p>
          {error && (
            <p className={errorText} role="alert">
              {error}
            </p>
          )}
        </div>
        <div>
          <h2 className={settingHeading}>Appearance</h2>
          <div className={settingRow}>
            <span className="flex-1">Theme</span>
            <Segmented label="Theme" options={THEMES} labels={THEME_LABELS} value={theme} onChange={setTheme} />
          </div>
          <div className={settingRow}>
            <span className="flex-1">Accent colour</span>
            <Segmented
              label="Accent colour"
              names={{ default: 'Monochrome' }}
              options={Object.keys(ACCENTS) as Accent[]}
              value={accent}
              onChange={setAccent}
              labels={
                Object.fromEntries(
                  Object.entries(ACCENTS).map(([name, color]) => [
                    name,
                    <span className="block size-4 rounded-full" style={{ background: color }} />,
                  ]),
                ) as Record<Accent, ReactNode>
              }
            />
          </div>
          <div className={settingRow}>
            <span className="flex-1">Tasks column</span>
            <Segmented label="Tasks column" options={['left', 'right'] as const} labels={SIDE_LABELS} value={side} onChange={setSide} />
          </div>
        </div>
        <div>
          <h2 className={settingHeading}>About</h2>
          <div className={settingRow}>
            <span className="flex-1">Signed in as</span>
            <span className="text-faint">{snapshot.login}</span>
          </div>
        </div>
      </div>
    </section>
  )
}
