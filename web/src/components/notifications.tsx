import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/api'
import { disableNotifications, enableNotifications, notificationTestMessage, readNotificationState } from '@/lib/notifications'
import type { NotificationState } from '@/lib/notifications'
import { settingRow } from '@/lib/styles'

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
  return (
    <section aria-label="Notifications">
      <Text as="h2" size="xs" tone="faint" weight="semibold" className="mb-1.5">
        Notifications
      </Text>
      <Text as="p" size="xs" tone="faint">
        Get a notification when Moxy finishes a task. Notifications contain titles only.
      </Text>
      {offline ? (
        <Text as="p" size="xs" tone="faint">
          Notification status unavailable while offline.
        </Text>
      ) : !state && !error ? (
        <Text as="p" size="xs" tone="faint">
          Checking notification status…
        </Text>
      ) : state?.kind === 'unsupported' ? (
        <Text as="p" size="xs" tone="faint">
          {state.reason}
        </Text>
      ) : state?.kind === 'blocked' ? (
        <Text as="p" size="xs" tone="faint">
          Notifications are blocked. Allow Moxy notifications in browser settings, then refresh the status.
        </Text>
      ) : state?.kind === 'on' ? (
        <Text as="p" size="xs" tone="faint">
          Notifications are enabled on this device.
        </Text>
      ) : state?.kind === 'renew' ? (
        <Text as="p" size="xs" tone="faint">
          Moxy’s notification key changed. Enable notifications again to renew this device.
        </Text>
      ) : (
        state && (
          <Text as="p" size="xs" tone="faint">
            Notifications are off on this device.
          </Text>
        )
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
