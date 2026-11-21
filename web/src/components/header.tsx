import { PanelBottom, PanelLeft, PanelRight, Settings as SettingsIcon } from 'lucide-react'

import type { HiddenLearnPane } from '@/components/learn'
import { PanelToggle } from '@/components/ui/panel-toggle'
import type { Connection } from '@/hooks/use-live-state'
import type { Route } from '@/lib/route'
import { ghost, mutedText } from '@/lib/styles'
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
  const hostTip = offline ? `${host} is offline` : reconnecting ? `Reconnecting to ${host}` : host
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
      <button
        className={cn(ghost, 'px-2 text-sm font-semibold', learning && 'text-muted-foreground')}
        type="button"
        aria-current={!learning || undefined}
        onClick={() => onNavigate({ kind: 'moxy' })}
      >
        Moxy
      </button>
      {learnPreview && (
        <button
          className={cn(ghost, 'px-2 text-sm', !learning && 'text-muted-foreground')}
          type="button"
          aria-current={learning || undefined}
          onClick={() => onNavigate({ kind: 'learn' })}
        >
          Learn
        </button>
      )}
      <span className={cn(mutedText, 'inline-flex items-center gap-1.5 px-1')} title={hostTip}>
        {(offline || reconnecting) && (
          <span
            className={cn(
              'size-1.75 flex-none rounded-full',
              offline ? 'bg-destructive' : 'animate-pulse bg-warning motion-reduce:animate-none',
            )}
            aria-hidden="true"
          />
        )}
      </span>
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
