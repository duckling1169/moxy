import { Gauge, ListTodo, MessageSquare, Settings as SettingsIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { TaskDetails } from '@/components/details'
import { Header } from '@/components/header'
import { Learn } from '@/components/learn'
import type { HiddenLearnPane } from '@/components/learn'
import { LimitsPanel } from '@/components/limits'
import { Settings } from '@/components/settings'
import { TaskList } from '@/components/task-list'
import { Button } from '@/components/ui/button'
import { PanelHeader } from '@/components/ui/panel-header'
import { ResizeHandle } from '@/components/ui/resize-handle'
import { Text } from '@/components/ui/text'
import { WorkerDetails } from '@/components/worker-details'
import type { ColumnWidth } from '@/hooks/use-column-width'
import { useLiveState } from '@/hooks/use-live-state'
import type { Connection } from '@/hooks/use-live-state'
import { usePaneLayout } from '@/hooks/use-pane-layout'
import { useRoute } from '@/hooks/use-route'
import { useStoredFlag, useStoredState } from '@/hooks/use-stored-state'
import type { Route } from '@/lib/route'
import { composerGutter, contentColumn, readingColumn } from '@/lib/styles'
import { useAccent, useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { PreviewBanner } from '@/preview/banner'

const ERROR_SHOWN_MS = 6000
const sandbox = import.meta.env.MODE === 'sandbox'

export function App() {
  const { snapshot, connection, denial } = useLiveState()
  const [learnPreview] = useState(() => sandbox || new URLSearchParams(window.location.search).get('preview') === 'learn')
  const theme = useTheme(learnPreview)
  const accent = useAccent()
  const [learnHidden, setLearnHidden] = useStoredState<HiddenLearnPane>('preview:learn:hidden', value =>
    value === 'map' || value === 'chat' ? value : '',
  )
  const [taskListOpen, setTaskListOpen] = useStoredFlag('task-list-open', true)
  const [limitsOpen, setLimitsOpen] = useStoredFlag('limits-open', true)
  const [mobileTaskListOpen, setMobileTaskListOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useStoredFlag(
    'details-open',
    true,
    new URLSearchParams(window.location.search).has('task') || /^#\/(tasks|workers)\//.test(window.location.hash) ? true : undefined,
  )
  const onHistoryChange = useCallback(
    (next: Route) => {
      setMobileTaskListOpen(false)
      if (next.kind === 'task' || next.kind === 'worker') setDetailsOpen(true)
    },
    [setDetailsOpen],
  )
  const [route, navigate] = useRoute(sandbox ? 'learn' : 'moxy', learnPreview, onHistoryChange)
  const hasDetails = route.kind === 'task' || route.kind === 'worker'
  const showingDetails = hasDetails && detailsOpen
  const { measureContainer, taskListWidth, detailsWidth, bothFit } = usePaneLayout({ taskListOpen, detailsOpen: showingDetails })
  const effectiveTaskListOpen = taskListOpen && (bothFit || !showingDetails)

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(null), ERROR_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [error])

  if (!snapshot || denial) return <Splash connection={connection} denial={denial} />

  const offline = connection === 'offline'
  const running = snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')
  const openRoute = (next: Route) => {
    setMobileTaskListOpen(false)
    if (next.kind === 'task' || next.kind === 'worker') {
      setDetailsOpen(true)
      if (!bothFit) setTaskListOpen(false)
    }
    navigate(next)
  }
  const toggleTaskList = () => {
    const next = !effectiveTaskListOpen
    setTaskListOpen(next)
    if (next && !bothFit) setDetailsOpen(false)
  }
  const toggleDetails = () => {
    const next = !detailsOpen
    setDetailsOpen(next)
    if (next && !bothFit) setTaskListOpen(false)
  }
  const back = () => {
    const worker = route.kind === 'worker' ? snapshot.workers.find(item => item.id === route.id) : undefined
    if (worker?.taskId) {
      openRoute({ kind: 'task', id: worker.taskId })
      return
    }
    setMobileTaskListOpen(true)
  }
  const detailsProps = {
    revision: snapshot.revision,
    offline,
    onNavigate: openRoute,
    onBack: back,
    onClose: () => setDetailsOpen(false),
    onError: setError,
  }

  return (
    <div className="flex h-full flex-col" data-offline={offline || undefined}>
      {sandbox && <PreviewBanner error={error} />}
      <Header
        host={snapshot.host}
        connection={connection}
        route={route}
        learnPreview={learnPreview}
        learnHidden={learnHidden}
        onToggleLearn={pane => setLearnHidden(learnHidden === pane ? '' : pane)}
        onNavigate={openRoute}
        taskListOpen={effectiveTaskListOpen}
        onToggleTaskList={toggleTaskList}
        detailsOpen={showingDetails}
        onToggleDetails={toggleDetails}
      />
      <div ref={measureContainer} className="flex min-h-0 flex-1">
        <Column
          className={cn('border-r', shown(effectiveTaskListOpen, mobileTaskListOpen))}
          width={taskListWidth}
          label="Tasks and workers"
        >
          <PanelHeader title="Tasks" as="h1" className="md:hidden" />
          <TaskList tasks={snapshot.tasks} workers={snapshot.workers} route={route} onNavigate={openRoute} />
          {route.kind !== 'quota' && (
            <div className="max-h-1/2 overflow-auto border-t px-1.5 py-2 max-md:hidden">
              <LimitsPanel
                limits={snapshot.limits}
                offline={offline}
                onError={setError}
                mode="compact"
                open={limitsOpen}
                onToggle={() => setLimitsOpen(!limitsOpen)}
              />
            </div>
          )}
          <ResizeHandle column={taskListWidth} edge="right" label="Resize tasks" onCollapse={() => setTaskListOpen(false)} />
        </Column>
        <main
          className={cn(
            contentColumn,
            'bg-background',
            shown(route.kind === 'moxy' || hasDetails, !mobileTaskListOpen && route.kind === 'moxy'),
          )}
        >
          <Conversation entries={snapshot.conversation} offline={offline} onError={setError} />
          {error && !sandbox && (
            <div className={cn(composerGutter, 'pt-1.5')} role="alert">
              <Text as="div" size="xs" tone="destructive" className={readingColumn}>
                {error}
              </Text>
            </div>
          )}
          <Composer orchestrator={snapshot.orchestrator} running={running} offline={offline} onError={setError} />
        </main>
        <section
          className={cn(
            contentColumn,
            'overflow-auto px-4 py-4.5',
            shown(route.kind === 'quota', !mobileTaskListOpen && route.kind === 'quota'),
          )}
          aria-label="Limits"
        >
          <LimitsPanel limits={snapshot.limits} offline={offline} onError={setError} mode="page" />
        </section>
        <Settings
          className={shown(route.kind === 'settings', !mobileTaskListOpen && route.kind === 'settings')}
          snapshot={snapshot}
          offline={offline}
          theme={theme}
          accent={accent}
        />
        {learnPreview && (
          <section
            className={cn(contentColumn, 'bg-background', shown(route.kind === 'learn', !mobileTaskListOpen && route.kind === 'learn'))}
            aria-label="Learn preview"
          >
            <Learn orchestrator={snapshot.orchestrator} hidden={learnHidden} onHide={setLearnHidden} />
          </section>
        )}
        {hasDetails && (
          <Column className={cn('border-l', shown(detailsOpen, !mobileTaskListOpen))} width={detailsWidth} label="Details">
            <ResizeHandle column={detailsWidth} edge="left" label="Resize details" onCollapse={() => setDetailsOpen(false)} />
            {route.kind === 'task' ? <TaskDetails id={route.id} {...detailsProps} /> : <WorkerDetails id={route.id} {...detailsProps} />}
          </Column>
        )}
      </div>
      <nav className="grid flex-none grid-cols-4 border-t bg-card pt-1 pb-safe md:hidden" aria-label="Sections">
        <TabButton
          on={!mobileTaskListOpen && (route.kind === 'moxy' || route.kind === 'learn')}
          icon={<MessageSquare />}
          label="Moxy"
          onClick={() => openRoute({ kind: 'moxy' })}
        />
        <TabButton on={mobileTaskListOpen || hasDetails} icon={<ListTodo />} label="Tasks" onClick={() => setMobileTaskListOpen(true)} />
        <TabButton
          on={!mobileTaskListOpen && route.kind === 'quota'}
          icon={<Gauge />}
          label="Limits"
          onClick={() => openRoute({ kind: 'quota' })}
        />
        <TabButton
          on={!mobileTaskListOpen && route.kind === 'settings'}
          icon={<SettingsIcon />}
          label="Settings"
          onClick={() => openRoute({ kind: 'settings' })}
        />
      </nav>
    </div>
  )
}

function shown(desktop: boolean, mobile: boolean): string {
  return cn(desktop ? 'md:flex' : 'md:hidden', mobile ? 'max-md:flex' : 'max-md:hidden')
}

function Column({ className, width, label, children }: { className: string; width: ColumnWidth; label: string; children: ReactNode }) {
  return (
    <aside
      className={cn(
        'relative min-h-0 flex-none flex-col bg-card max-md:static max-md:min-w-0! max-md:w-full! max-md:border-0 max-md:bg-background',
        className,
      )}
      style={{ width: width.width, minWidth: width.min }}
      aria-label={label}
    >
      {children}
    </aside>
  )
}

function TabButton({ on, icon, label, onClick }: { on: boolean; icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <Button variant="tab" size="tab" className={cn(on && 'text-foreground')} aria-current={on || undefined} onClick={onClick}>
      {icon}
      {label}
    </Button>
  )
}

function Splash({ connection, denial }: { connection: Connection; denial: string | null }) {
  return (
    <div className="grid h-full place-items-center px-4 text-center">
      {denial ? (
        <Text as="p" tone="faint" role="alert">
          {denial}
        </Text>
      ) : (
        <Text tone="faint">{connection === 'offline' ? 'Moxy is not reachable.' : 'Connecting to Moxy…'}</Text>
      )}
    </div>
  )
}
