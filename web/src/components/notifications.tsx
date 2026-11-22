import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/api'
import { disableNotifications, enableNotifications, notificationTestMessage, readNotificationState } from '@/lib/notifications'
import type { NotificationState } from '@/lib/notifications'
import { settingRow } from '@/lib/styles'

function notificationStatusText(offline: boolean, state: NotificationState | null, error: string | null): string | null {
  if (offline) return 'Notification status unavailable while offline.'
  if (!state && !error) return 'Checking notification status…'
  if (!state) return null
  switch (state.kind) {
    case 'unsupported':
      return state.reason
    case 'blocked':
      return 'Notifications are blocked. Allow Moxy notifications in browser settings, then refresh the status.'
    case 'on':
      return 'Notifications are enabled on this device.'
    case 'renew':
      return 'Moxy’s notification key changed. Enable notifications again to renew this device.'
    case 'off':
      return 'Notifications are off on this device.'
  }
}

export function NotificationSettings({ offline }: { offline: boolean }) {
  const [state, setState] = useState<NotificationState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (offline) return
    let live = true
    readNotificationState(api).then(
      next => {
        if (live) {
          setState(next)
          setError(null)
        }
      },
      () => {
        if (live) setError('Could not read notification settings. Try refreshing the status.')
      },
    )
    return () => {
      live = false
    }
  }, [offline])

  const act = async (work: () => Promise<void>) => {
    if (offline || busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await work()
    } catch (failure) {
      setState(null)
      try {
        setState(await readNotificationState(api))
      } catch {}
      setError(failure instanceof Error ? failure.message : 'Could not update notifications.')
    } finally {
      setBusy(false)
    }
  }
  const action = (label: string, work: () => Promise<void>, disabled = false) => (
    <Button variant="outline" size="sm" disabled={offline || busy || disabled} onClick={() => void act(work)}>
      {label}
    </Button>
  )
  const hasDeviceStatus = state && 'devices' in state
  const statusText = notificationStatusText(offline, state, error)
  return (
    <section aria-label="Notifications">
      <SectionTitle className="mb-1.5">Notifications</SectionTitle>
      <Text as="p" size="xs" tone="faint">
        Get a notification when Moxy finishes a task. Notifications contain titles only.
      </Text>
      {statusText && (
        <Text as="p" size="xs" tone="faint">
          {statusText}
        </Text>
      )}
      <div className={settingRow}>
        <span className="flex-1">Your registered devices</span>
        <span>{offline || !hasDeviceStatus ? '—' : state.devices}</span>
      </div>
      <div className={settingRow}>
        {hasDeviceStatus && state.kind !== 'on' && action('Enable notifications', async () => setState(await enableNotifications(api)))}
        {hasDeviceStatus && state.kind === 'on' && action('Disable on this device', async () => setState(await disableNotifications(api)))}
        {hasDeviceStatus &&
          action(
            'Send notification test',
            async () => {
              const report = await api.pushTest()
              setNotice(notificationTestMessage(report))
              if (report.errors.length) setError(`Push service errors: ${report.errors.join('; ')}`)
              setState(await readNotificationState(api))
            },
            state.devices === 0,
          )}
        {action('Refresh notification status', async () => setState(await readNotificationState(api)))}
      </div>
      {notice && (
        <Text as="p" size="xs" tone="faint" role="status">
          {notice}
        </Text>
      )}
      {error && (
        <Text as="p" tone="destructive" className="whitespace-pre-wrap" role="alert">
          {error}
        </Text>
      )}
    </section>
  )
}
