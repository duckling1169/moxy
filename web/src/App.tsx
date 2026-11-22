import { Gauge, ListTodo, MessageSquare, Settings as SettingsIcon, X } from 'lucide-react'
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
import { contentColumn } from '@/lib/styles'
import { useAccent, useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { PreviewBanner } from '@/preview/banner'

const ERROR_SHOWN_MS = 10_000
const sandbox = import.meta.env.MODE === 'sandbox'

export function App() {
  const { snapshot, connection, denial } = useLiveState()
  const theme = useTheme(sandbox)
  const accent = useAccent()
  const [learnHidden, setLearnHidden] = useStoredState<HiddenLearnPane>('learn:hidden', value =>
    value === 'map' || value === 'chat' ? value : '',
  )
  const [taskListOpen, setTaskListOpen] = useStoredFlag('task-list-open', true)
  const [limitsOpen, setLimitsOpen] = useStoredFlag('limits-open', true)
  const [error, setError] = useState<string | null>(null)
  const [priorRoute, setPriorRoute] = useState<Route>({ kind: 'moxy' })
  const [learnMounted, setLearnMounted] = useState(false)
  const [detailsOpen, setDetailsOpen] = useStoredFlag(
    'details-open',
    true,
    new URLSearchParams(window.location.search).has('task') || /^#\/(tasks|workers)\//.test(window.location.hash) ? true : undefined,
  )
  const onHistoryChange = useCallback(
    (next: Route) => {
      if (next.kind === 'task' || next.kind === 'worker') setDetailsOpen(true)
      if (next.kind === 'tasks') setTaskListOpen(true)
      if (next.kind === 'learn') setLearnMounted(true)
    },
    [setDetailsOpen, setTaskListOpen],
  )
  const [route, navigate] = useRoute(sandbox ? 'learn' : 'moxy', onHistoryChange)
  const mountLearn = learnMounted || route.kind === 'learn'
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
    if (route.kind !== 'settings' && route.kind !== 'quota' && (next.kind === 'settings' || next.kind === 'quota')) {
      setPriorRoute(route)
    }
    if (next.kind === 'task' || next.kind === 'worker') {
      setDetailsOpen(true)
      if (!bothFit) setTaskListOpen(false)
    }
    if (next.kind === 'tasks') setTaskListOpen(true)
    if (next.kind === 'learn') setLearnMounted(true)
    navigate(next)
  }
  const toggleView = (view: 'quota' | 'settings') => {
    if (route.kind === view) openRoute(priorRoute)
    else openRoute({ kind: view })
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
    if (worker?.taskId) openRoute({ kind: 'task', id: worker.taskId })
    else openRoute({ kind: 'tasks' })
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
        connection={connection}
        route={route}
        learnHidden={learnHidden}
        onToggleLearn={pane => setLearnHidden(learnHidden === pane ? '' : pane)}
        onNavigate={openRoute}
        onToggleView={toggleView}
        taskListOpen={effectiveTaskListOpen}
        onToggleTaskList={toggleTaskList}
        detailsOpen={showingDetails}
        onToggleDetails={toggleDetails}
      />
      {error && !sandbox && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      <div ref={measureContainer} className="flex min-h-0 flex-1">
        <Column
          className={cn('border-r', shown(effectiveTaskListOpen, route.kind === 'tasks'))}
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
            shown(route.kind === 'moxy' || route.kind === 'tasks' || hasDetails, route.kind === 'moxy'),
          )}
        >
          <Conversation entries={snapshot.conversation} offline={offline} onError={setError} />
          <Composer orchestrator={snapshot.orchestrator} running={running} offline={offline} onError={setError} />
        </main>
        <section className={cn(contentColumn, 'bg-background', shown(route.kind === 'quota', route.kind === 'quota'))} aria-label="Limits">
          <PanelHeader title="Limits" as="h1" />
          <div className="flex-1 overflow-auto px-4 py-4.5">
            <LimitsPanel limits={snapshot.limits} offline={offline} mode="page" />
          </div>
        </section>
        <Settings
          className={shown(route.kind === 'settings', route.kind === 'settings')}
          snapshot={snapshot}
          offline={offline}
          theme={theme}
          accent={accent}
        />
        {mountLearn && (
          <section className={cn(contentColumn, 'bg-background', shown(route.kind === 'learn', route.kind === 'learn'))} aria-label="Learn">
            <Learn
              topics={snapshot.learnTopics}
              homeRunning={snapshot.learnHomeRunning}
              revision={snapshot.revision}
              topicId={route.kind === 'learn' ? (route.topicId ?? null) : null}
              onSelectTopic={id => openRoute(id ? { kind: 'learn', topicId: id } : { kind: 'learn' })}
              orchestrator={snapshot.orchestrator}
              offline={offline}
              hidden={learnHidden}
              onHide={setLearnHidden}
              onError={setError}
            />
          </section>
        )}
        {hasDetails && (
          <Column className={cn('border-l', shown(detailsOpen, hasDetails))} width={detailsWidth} label="Details">
            <ResizeHandle column={detailsWidth} edge="left" label="Resize details" onCollapse={() => setDetailsOpen(false)} />
            {route.kind === 'task' ? <TaskDetails id={route.id} {...detailsProps} /> : <WorkerDetails id={route.id} {...detailsProps} />}
          </Column>
        )}
      </div>
      <nav className="grid flex-none grid-cols-4 border-t bg-card pt-1 pb-safe md:hidden" aria-label="Sections">
        <TabButton
          on={route.kind === 'moxy' || route.kind === 'learn'}
          icon={<MessageSquare />}
          label="Moxy"
          onClick={() => openRoute({ kind: 'moxy' })}
        />
        <TabButton
          on={route.kind === 'tasks' || hasDetails}
          icon={<ListTodo />}
          label="Tasks"
          onClick={() => openRoute({ kind: 'tasks' })}
        />
        <TabButton on={route.kind === 'quota'} icon={<Gauge />} label="Limits" onClick={() => openRoute({ kind: 'quota' })} />
        <TabButton
          on={route.kind === 'settings'}
          icon={<SettingsIcon />}
          label="Settings"
          onClick={() => openRoute({ kind: 'settings' })}
        />
      </nav>
    </div>
  )
}

function ErrorBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div
      className="flex flex-none items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
      role="alert"
    >
      <span className="min-w-0 flex-1 whitespace-pre-wrap">{message}</span>
      <Button
        variant="icon"
        size="icon"
        className="size-7 shrink-0 justify-center p-0 text-destructive hover:bg-destructive/15 hover:text-destructive max-md:size-9 [&_svg]:size-3.5"
        aria-label="Dismiss error"
        onClick={onDismiss}
      >
        <X />
      </Button>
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
    <Button
      variant="tab"
      size="tab"
      className={cn(on && 'font-medium text-primary')}
      aria-current={on ? 'page' : undefined}
      onClick={onClick}
    >
      {icon}
      {label}
    </Button>
  )
}

function Splash({ connection, denial }: { connection: Connection; denial: string | null }) {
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
      <div className="flex flex-col items-center gap-3">
        <Text as="p" tone="muted">
          Moxy is not reachable.
        </Text>
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          Retry
        </Button>
      </div>
    )
  }
  return <div className="grid h-full place-items-center px-4 text-center">{content}</div>
}
