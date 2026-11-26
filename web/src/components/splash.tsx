import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import type { Connection } from '@/hooks/use-live-state'

export function Splash({ connection, denial, onReconnect }: { connection: Connection; denial: string | null; onReconnect: () => void }) {
  let content: ReactNode = <Text tone="faint">Connecting to Moxy…</Text>
  if (denial) {
    content = (
      <div className="flex max-w-sm flex-col items-center gap-1.5">
        <Text as="h1" size="base" weight="semibold" tone="destructive">
          Access denied
        </Text>
        <Text as="p" size="sm" tone="destructive" role="alert">
          {denial}
        </Text>
      </div>
    )
  } else if (connection === 'offline') {
    content = (
      <EmptyState
        title="Can't connect to Moxy"
        description="Check your connection and make sure Moxy is running."
        action={
          <Button variant="outline" size="sm" onClick={onReconnect}>
            Reconnect
          </Button>
        }
      />
    )
  }
  return <div className="grid h-full place-items-center px-4 text-center">{content}</div>
}
