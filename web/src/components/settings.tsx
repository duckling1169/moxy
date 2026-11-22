import { useState } from 'react'
import type { ReactNode } from 'react'

import type { Snapshot } from '@contracts/api'
import { NotificationSettings } from '@/components/notifications'
import { Button } from '@/components/ui/button'
import { PanelHeader } from '@/components/ui/panel-header'
import { SectionTitle } from '@/components/ui/section-title'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { contentColumn, field, settingRow } from '@/lib/styles'
import { ACCENTS, THEMES } from '@/lib/theme'
import type { Accent, Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const THEME_LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' }

export function Settings({
  className,
  snapshot,
  offline,
  theme: [theme, setTheme],
  accent: [accent, setAccent],
}: {
  className: string
  snapshot: Snapshot
  offline: boolean
  theme: readonly [Theme, (theme: Theme) => void]
  accent: readonly [Accent, (accent: Accent) => void]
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
    <section className={cn(contentColumn, 'bg-background', className)} aria-label="Settings">
      <PanelHeader title="Settings" as="h1" />
      <div className="flex-1 overflow-auto px-4 py-4.5">
        <div className="mx-auto flex w-full max-w-140 flex-col gap-4.5">
          <NotificationSettings offline={offline} />
          <div>
            <SectionTitle className="mb-1.5">Limits refresh</SectionTitle>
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
              <Button
                variant="outline"
                size="sm"
                disabled={
                  offline || saving || minutes === '' || !Number.isInteger(Number(minutes)) || Number(minutes) < 0 || Number(minutes) > 1440
                }
                onClick={() => void save()}
              >
                Save limits timer
              </Button>
            </div>
            <Text as="p" size="xs" tone="faint">
              {snapshot.settings.limitsRefreshMinutes === 0
                ? 'Automatic refresh is off.'
                : `Refreshes Codex and Antigravity every ${snapshot.settings.limitsRefreshMinutes} minutes.`}{' '}
              Claude is only checked when you press Recheck. Set 0 to turn automatic refresh off.
            </Text>
            {error && (
              <Text as="p" tone="destructive" className="whitespace-pre-wrap" role="alert">
                {error}
              </Text>
            )}
          </div>
          <div>
            <SectionTitle className="mb-1.5">Appearance</SectionTitle>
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
          </div>
          <div>
            <SectionTitle className="mb-1.5">About</SectionTitle>
            <div className={settingRow}>
              <span className="flex-1">Signed in as</span>
              <Text tone="faint">{snapshot.login}</Text>
            </div>
            <div className={settingRow}>
              <span className="flex-1">Host</span>
              <Text tone="faint">{snapshot.host}</Text>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
