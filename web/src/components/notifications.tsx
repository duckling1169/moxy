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
  const [busyAction, setBusyAction] = useState<string | null>(null)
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

  const act = async (name: string, work: () => Promise<void>) => {
    if (offline || busyAction) return
    setBusyAction(name)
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
      setBusyAction(null)
    }
  }

  const busy = busyAction !== null
  const hasDeviceStatus = state && 'devices' in state
  const unsupported = state?.kind === 'unsupported'
  const statusText = notificationStatusText(offline, state, error)

  return (
    <section aria-label="Notifications">
      <SectionTitle className="mb-1.5">Notifications</SectionTitle>
      <div className="mb-1 flex flex-col gap-1">
        <Text as="p" size="xs" tone="faint">
          Get a notification when Moxy finishes a task. Notifications contain titles only.
        </Text>
        {statusText && (
          <Text as="p" size="xs" tone="faint">
            {statusText}
          </Text>
        )}
      </div>
      {!unsupported && (
        <div>
          <div className={settingRow}>
            <span className="flex-1">Registered devices</span>
            <Text tone="muted" className="tabular-nums">
              {offline || !hasDeviceStatus ? '—' : state.devices}
            </Text>
          </div>
          <div className={settingRow}>
            {hasDeviceStatus && state.kind !== 'on' && (
              <Button
                variant="primary"
                size="sm"
                disabled={offline || busy}
                onClick={() => void act('enable', async () => setState(await enableNotifications(api)))}
              >
                {busyAction === 'enable' ? 'Enabling…' : 'Enable'}
              </Button>
            )}
            {hasDeviceStatus && state.kind === 'on' && (
              <Button
                variant="outline"
                size="sm"
                disabled={offline || busy}
                onClick={() => void act('disable', async () => setState(await disableNotifications(api)))}
              >
                {busyAction === 'disable' ? 'Disabling…' : 'Disable'}
              </Button>
            )}
            {hasDeviceStatus && (
              <Button
                variant="outline"
                size="sm"
                disabled={offline || busy || state.devices === 0}
                onClick={() =>
                  void act('test', async () => {
                    const report = await api.pushTest()
                    setNotice(notificationTestMessage(report))
                    if (report.errors.length) setError(`Push service errors: ${report.errors.join('; ')}`)
                    setState(await readNotificationState(api))
                  })
                }
              >
                {busyAction === 'test' ? 'Sending…' : 'Send test'}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={offline || busy}
              onClick={() => void act('refresh', async () => setState(await readNotificationState(api)))}
            >
              {busyAction === 'refresh' ? 'Refreshing…' : 'Refresh'}
            </Button>
          </div>
        </div>
      )}
      {notice && (
        <Text as="p" size="xs" tone="faint" className="mt-1.5" role="status">
          {notice}
        </Text>
      )}
      {error && (
        <Text as="p" size="xs" tone="destructive" className="mt-1.5 whitespace-pre-wrap" role="alert">
          {error}
        </Text>
      )}
    </section>
  )
}
