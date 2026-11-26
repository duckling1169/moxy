import { Gauge, PanelBottom, PanelLeft, PanelRight, PanelTop, Settings as SettingsIcon } from 'lucide-react'

import type { HiddenLearnPane } from '@/components/learn'
import { Button } from '@/components/ui/button'
import { PanelToggle } from '@/components/ui/panel-toggle'
import type { Connection } from '@/hooks/use-live-state'
import type { Route } from '@/lib/route'
import { selectedItem } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function Header({
  connection,
  onReconnect,
  route,
  learnRoute,
  learnHidden,
  onToggleLearn,
  onNavigate,
  onToggleView,
  taskListOpen,
  onToggleTaskList,
  mobileLearnTopicsOpen,
  onToggleMobileLearnTopics,
  detailsOpen,
  onToggleDetails,
}: {
  connection: Connection
  onReconnect: () => void
  route: Route
  learnRoute: Route
  learnHidden: HiddenLearnPane
  onToggleLearn: (pane: 'map' | 'chat') => void
  onNavigate: (route: Route) => void
  onToggleView: (view: 'quota' | 'settings') => void
  taskListOpen: boolean
  onToggleTaskList: () => void
  mobileLearnTopicsOpen: boolean
  onToggleMobileLearnTopics: () => void
  detailsOpen: boolean
  onToggleDetails: () => void
}) {
  const offline = connection === 'offline'
  const reconnecting = connection === 'reconnecting'
  const learning = route.kind === 'learn'
  const onMoxy = route.kind === 'moxy' || route.kind === 'tasks' || route.kind === 'task' || route.kind === 'worker'
  const canShowDetails = route.kind === 'task' || route.kind === 'worker'
  const sidebarNoun = learning ? 'topics' : 'tasks'

  return (
    <header className="app-header flex min-h-11 flex-none flex-wrap items-center gap-1.5 border-b bg-background px-2.5 py-0.5">
      <span className="shrink-0 px-2 text-sm font-semibold md:hidden">{learning ? 'Learn' : 'Moxy'}</span>
      <Button
        variant="ghost"
        className={cn(
          'shrink-0 px-2.5 text-sm font-medium text-muted-foreground hover:text-foreground max-md:hidden',
          onMoxy && selectedItem,
        )}
        aria-current={onMoxy ? 'page' : undefined}
        onClick={() => onNavigate({ kind: 'moxy' })}
      >
        Moxy
      </Button>
      <Button
        variant="ghost"
        className={cn(
          'shrink-0 px-2.5 text-sm font-medium text-muted-foreground hover:text-foreground max-md:hidden',
          learning && selectedItem,
        )}
        aria-current={learning ? 'page' : undefined}
        onClick={() => onNavigate(learnRoute)}
      >
        Learn
      </Button>
      {(offline || reconnecting) && (
        <span
          role="status"
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
            offline ? 'bg-destructive/12 text-destructive' : 'bg-warning/12 text-warning',
          )}
        >
          <span
            className={cn(
              'size-1.5 flex-none rounded-full',
              offline ? 'bg-destructive' : 'animate-pulse bg-warning motion-reduce:animate-none',
            )}
            aria-hidden="true"
          />
          {offline ? 'Offline' : 'Reconnecting…'}
        </span>
      )}
      {offline && (
        <Button variant="link" size="sm" onClick={onReconnect}>
          Reconnect
        </Button>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <div role="group" aria-label="Layout controls" className="flex items-center gap-0.5">
          <PanelToggle
            className="max-md:hidden"
            label={`${taskListOpen ? 'Hide' : 'Show'} ${sidebarNoun}`}
            on={taskListOpen}
            onClick={onToggleTaskList}
          >
            <PanelLeft />
          </PanelToggle>
          {learning && (
            <PanelToggle
              className="md:hidden"
              label={`${mobileLearnTopicsOpen ? 'Hide' : 'Show'} topics`}
              on={mobileLearnTopicsOpen}
              onClick={onToggleMobileLearnTopics}
            >
              <PanelLeft />
            </PanelToggle>
          )}
          {learning &&
            (['map', 'chat'] as const).map(pane => (
              <PanelToggle
                key={pane}
                label={`${learnHidden === pane ? 'Show' : 'Hide'} ${pane}`}
                on={learnHidden !== pane}
                onClick={() => onToggleLearn(pane)}
              >
                {pane === 'map' ? <PanelTop /> : <PanelBottom />}
              </PanelToggle>
            ))}
          <PanelToggle
            className="max-md:hidden"
            label={detailsOpen ? 'Hide details' : 'Show details'}
            on={detailsOpen}
            disabled={!canShowDetails}
            onClick={onToggleDetails}
          >
            <PanelRight />
          </PanelToggle>
        </div>
        <span className="mx-0.5 h-4 w-px bg-border max-md:hidden" aria-hidden="true" />
        <div className="flex items-center gap-0.5 max-md:hidden">
          <PanelToggle label="Limits" on={route.kind === 'quota'} onClick={() => onToggleView('quota')}>
            <Gauge />
          </PanelToggle>
          <PanelToggle label="Settings" on={route.kind === 'settings'} onClick={() => onToggleView('settings')}>
            <SettingsIcon />
          </PanelToggle>
        </div>
      </div>
    </header>
  )
}
