import { PanelBottom, PanelLeft, PanelRight, Settings as SettingsIcon } from 'lucide-react'

import type { HiddenLearnPane } from '@/components/learn'
import { Button } from '@/components/ui/button'
import { PanelToggle } from '@/components/ui/panel-toggle'
import { Text } from '@/components/ui/text'
import type { Connection } from '@/hooks/use-live-state'
import type { Route } from '@/lib/route'
import { cn } from '@/lib/utils'

export type Side = 'left' | 'right'

export function Header({
  host,
  connection,
  route,
  learnPreview,
  learnHidden,
  onToggleLearn,
  onNavigate,
  side,
  taskListOpen,
  onToggleTaskList,
  detailsOpen,
  onToggleDetails,
}: {
  host: string
  connection: Connection
  route: Route
  learnPreview: boolean
  learnHidden: HiddenLearnPane
  onToggleLearn: (pane: 'map' | 'chat') => void
  onNavigate: (route: Route) => void
  side: Side
  taskListOpen: boolean
  onToggleTaskList: () => void
  detailsOpen: boolean
  onToggleDetails: () => void
}) {
  const offline = connection === 'offline'
  const reconnecting = connection === 'reconnecting'
  const learning = route.kind === 'learn'
  const canShowDetails = route.kind === 'task' || route.kind === 'worker'
  let hostTip = host
  if (offline) hostTip = `${host} is offline`
  else if (reconnecting) hostTip = `Reconnecting to ${host}`
  const taskListToggle = (
    <PanelToggle className="max-md:hidden" label={taskListOpen ? 'Hide tasks' : 'Show tasks'} on={taskListOpen} onClick={onToggleTaskList}>
      {side === 'left' ? <PanelLeft /> : <PanelRight />}
    </PanelToggle>
  )
  const detailsToggle = (
    <PanelToggle
      className="max-md:hidden"
      label={detailsOpen ? 'Hide details' : 'Show details'}
      on={detailsOpen}
      disabled={!canShowDetails}
      onClick={onToggleDetails}
    >
      {side === 'left' ? <PanelRight /> : <PanelLeft />}
    </PanelToggle>
  )
  return (
    <header className="flex h-11 flex-none items-center gap-1.5 border-b bg-background px-2.5">
      <Button
        variant="ghost"
        className={cn('px-2 text-sm font-semibold', learning && 'text-muted-foreground')}
        aria-current={!learning || undefined}
        onClick={() => onNavigate({ kind: 'moxy' })}
      >
        Moxy
      </Button>
      {learnPreview && (
        <Button
          variant="ghost"
          className={cn('px-2 text-sm', !learning && 'text-muted-foreground')}
          aria-current={learning || undefined}
          onClick={() => onNavigate({ kind: 'learn' })}
        >
          Learn
        </Button>
      )}
      <Text size="xs" tone="muted" className="inline-flex items-center gap-1.5 px-1" title={hostTip}>
        {(offline || reconnecting) && (
          <span
            className={cn(
              'size-1.75 flex-none rounded-full',
              offline ? 'bg-destructive' : 'animate-pulse bg-warning motion-reduce:animate-none',
            )}
            aria-hidden="true"
          />
        )}
      </Text>
      <span className="flex-1" />
      <div role="group" aria-label="Layout controls" className="flex items-center gap-0.5">
        {side === 'left' ? taskListToggle : detailsToggle}
        {learning &&
          (['map', 'chat'] as const).map(pane => (
            <PanelToggle
              key={pane}
              label={`${learnHidden === pane ? 'Show' : 'Hide'} ${pane}`}
              on={learnHidden !== pane}
              onClick={() => onToggleLearn(pane)}
            >
              <PanelBottom>
                {learnHidden !== pane && (
                  <rect
                    x="3"
                    y={pane === 'map' ? 3 : 15}
                    width="18"
                    height={pane === 'map' ? 12 : 6}
                    rx="1"
                    className="fill-current stroke-none opacity-25"
                  />
                )}
              </PanelBottom>
            </PanelToggle>
          ))}
        {side === 'left' ? detailsToggle : taskListToggle}
      </div>
      <PanelToggle
        className="max-md:hidden"
        label="Settings"
        on={route.kind === 'settings'}
        onClick={() => onNavigate({ kind: 'settings' })}
      >
        <SettingsIcon />
      </PanelToggle>
    </header>
  )
}
