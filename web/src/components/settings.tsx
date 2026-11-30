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
import { AREA_CREDIT } from '@/lib/topic-layout'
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
  const rawMinutes = minutes ?? String(snapshot.settings.limitsRefreshMinutes)
  const parsedMinutes = Number(rawMinutes)
  const minutesValid = rawMinutes.trim() !== '' && Number.isInteger(parsedMinutes) && parsedMinutes >= 0 && parsedMinutes <= 1440
  const minutesDirty = minutes !== null && (!minutesValid || parsedMinutes !== snapshot.settings.limitsRefreshMinutes)
  const showValidation = minutes !== null && !minutesValid

  const save = async () => {
    if (!minutesDirty || !minutesValid) return
    setSaving(true)
    setError(null)
    try {
      await api.settings({ limitsRefreshMinutes: parsedMinutes })
      setMinutes(null)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className={cn(contentColumn, 'bg-background', className)} aria-label="Settings">
      <PanelHeader title="Settings" as="h1" />
      <div className="flex-1 overflow-auto px-4 py-4.5">
        <div className="mx-auto flex w-full max-w-140 flex-col gap-5">
          <NotificationSettings offline={offline} />
          <div>
            <SectionTitle className="mb-1.5">Limits refresh</SectionTitle>
            <div className={cn(settingRow, 'border-b-0')}>
              <label className="flex-1" htmlFor="limits-minutes">
                Refresh every
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="limits-minutes"
                  className={cn(field, 'w-17.5 px-2 py-1 tabular-nums max-md:min-h-9 max-md:text-base')}
                  type="number"
                  min="0"
                  step="1"
                  max="1440"
                  value={rawMinutes}
                  disabled={offline || saving}
                  aria-invalid={showValidation || undefined}
                  onChange={event => setMinutes(event.target.value)}
                  aria-label="Limits refresh minutes"
                />
                <Text size="xs" tone="muted">
                  min
                </Text>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={offline || saving || !minutesDirty || !minutesValid}
                  onClick={() => void save()}
                >
                  {saving ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </div>
            {showValidation && (
              <Text as="p" size="xs" tone="destructive" className="mt-1" role="alert">
                Enter a whole number from 0 to 1440.
              </Text>
            )}
            <Text as="p" size="xs" tone="faint" className="mt-1.5">
              {snapshot.settings.limitsRefreshMinutes === 0
                ? 'Automatic refresh is off.'
                : `Refreshes Codex and Antigravity every ${snapshot.settings.limitsRefreshMinutes} minutes.`}{' '}
              Claude is only checked when you select Check on its row. Set 0 to turn automatic refresh off.
            </Text>
            {error && (
              <Text as="p" size="xs" tone="destructive" className="mt-1.5 whitespace-pre-wrap" role="alert">
                {error}
              </Text>
            )}
          </div>
          <div>
            <SectionTitle className="mb-1.5">Appearance</SectionTitle>
            <div>
              <div className={settingRow}>
                <span className="flex-1">Theme</span>
                <Segmented label="Theme" options={THEMES} labels={THEME_LABELS} value={theme} onChange={setTheme} />
              </div>
              <div className={cn(settingRow, 'max-sm:flex-col max-sm:items-start max-sm:gap-2')}>
                <span className="flex-1">Accent colour</span>
                <Segmented
                  label="Accent colour"
                  names={{ default: 'Monochrome' }}
                  options={Object.keys(ACCENTS) as Accent[]}
                  value={accent}
                  onChange={setAccent}
                  itemClassName="px-2 max-md:px-2.5"
                  labels={
                    Object.fromEntries(
                      Object.entries(ACCENTS).map(([name, color]) => [
                        name,
                        <span
                          className={cn(
                            'block size-4 rounded-full',
                            name === accent && 'ring-2 ring-foreground ring-offset-2 ring-offset-background',
                          )}
                          style={{ background: color }}
                        />,
                      ]),
                    ) as Record<Accent, ReactNode>
                  }
                />
              </div>
            </div>
          </div>
          <div>
            <SectionTitle className="mb-1.5">About</SectionTitle>
            <div>
              <div className={settingRow}>
                <span className="flex-1">Signed in as</span>
                <Text tone="muted">{snapshot.login}</Text>
              </div>
              <div className={settingRow}>
                <span className="flex-1">Host</span>
                <Text tone="muted">{snapshot.host}</Text>
              </div>
            </div>
            <Text as="p" size="2xs" tone="muted" className="mt-1.5">
              {AREA_CREDIT}
            </Text>
          </div>
        </div>
      </div>
    </section>
  )
}
