import { BookOpen, Gauge, ListTodo, MessageSquare, Settings as SettingsIcon } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { TaskDetails } from '@/components/details'
import { ErrorBanner } from '@/components/error-banner'
import { Header } from '@/components/header'
import { Learn } from '@/components/learn'
import type { HiddenLearnPane } from '@/components/learn'
import { LimitsPanel } from '@/components/limits'
import { Settings } from '@/components/settings'
import { Splash } from '@/components/splash'
import { TaskList } from '@/components/task-list'
import { Button } from '@/components/ui/button'
import { PanelHeader } from '@/components/ui/panel-header'
import { ResizeHandle } from '@/components/ui/resize-handle'
import { WorkerDetails } from '@/components/worker-details'
import type { ColumnWidth } from '@/hooks/use-column-width'
import { useLiveState } from '@/hooks/use-live-state'
import { ModelCatalogOffline } from '@/hooks/use-model-catalog'
import { usePaneLayout } from '@/hooks/use-pane-layout'
import { useRoute } from '@/hooks/use-route'
import { useStoredFlag, useStoredState } from '@/hooks/use-stored-state'
import type { Route } from '@/lib/route'
import { contentColumn, selectedItem } from '@/lib/styles'
import { useAccent, useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { PreviewBanner } from '@/preview/banner'

const LearnTopicList = lazy(() => import('@/components/learn-topic-list'))

const ERROR_SHOWN_MS = 10_000
const sandbox = import.meta.env.MODE === 'sandbox'

export function App() {
  const live = useLiveState()
  const { snapshot, connection, denial, reconnect } = live
  const theme = useTheme(sandbox)
  const accent = useAccent()
  const [learnHidden, setLearnHidden] = useStoredState<HiddenLearnPane>('learn:hidden', value =>
    value === 'map' || value === 'chat' ? value : '',
  )
  const [lastLearnTopic, setLastLearnTopic] = useStoredState<string | null>(
    'learn:last-topic',
    value => (value ? value : null),
    value => value ?? '',
  )
  const [taskListOpen, setTaskListOpen] = useStoredFlag('task-list-open', true)
  const [limitsOpen, setLimitsOpen] = useStoredFlag('limits-open', true)
  const [mobileLearnTopicsOpen, setMobileLearnTopicsOpen] = useState(false)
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
    if (route.kind === 'learn' && route.topicId) setLastLearnTopic(route.topicId)
  }, [route, setLastLearnTopic])

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(null), ERROR_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [error])

  if (!snapshot || denial) return <Splash connection={connection} denial={denial} onReconnect={reconnect} />

  const offline = connection === 'offline'
  const learning = route.kind === 'learn'
  const running = snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')
  const learnRoute: Route =
    lastLearnTopic && snapshot.learnTopics.some(topic => topic.id === lastLearnTopic)
      ? { kind: 'learn', topicId: lastLearnTopic }
      : { kind: 'learn' }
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
    else setMobileLearnTopicsOpen(false)
    navigate(next)
  }
  const selectLearnTopic = (id: string | null) => {
    if (id) {
      setMobileLearnTopicsOpen(false)
      openRoute({ kind: 'learn', topicId: id })
      return
    }
    setLastLearnTopic(null)
    openRoute({ kind: 'learn' })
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
    <ModelCatalogOffline value={offline}>
      <div className="flex h-full flex-col" data-offline={offline || undefined}>
        {sandbox && <PreviewBanner error={error} />}
        <Header
          connection={connection}
          onReconnect={reconnect}
          route={route}
          learnRoute={learnRoute}
          learnHidden={learnHidden}
          onToggleLearn={pane => setLearnHidden(learnHidden === pane ? '' : pane)}
          onNavigate={openRoute}
          onToggleView={toggleView}
          taskListOpen={effectiveTaskListOpen}
          onToggleTaskList={toggleTaskList}
          mobileLearnTopicsOpen={mobileLearnTopicsOpen}
          onToggleMobileLearnTopics={() => setMobileLearnTopicsOpen(open => !open)}
          detailsOpen={showingDetails}
          onToggleDetails={toggleDetails}
        />
        {error && !sandbox && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
        <div ref={measureContainer} className="flex min-h-0 flex-1">
          <Column
            className={cn('border-r', shown(effectiveTaskListOpen, route.kind === 'tasks' || (learning && mobileLearnTopicsOpen)))}
            width={taskListWidth}
            label={learning ? 'Topics' : 'Tasks and workers'}
          >
            <PanelHeader title={learning ? 'Topics' : 'Tasks'} as="h1" className="md:hidden" />
            {learning ? (
              <Suspense fallback={null}>
                <LearnTopicList topics={snapshot.learnTopics} selectedTopicId={route.topicId ?? null} onSelectTopic={selectLearnTopic} />
              </Suspense>
            ) : (
              <TaskList
                snapshot={snapshot}
                completedTasks={live.completedTasks}
                standaloneWorkers={live.standaloneWorkers}
                offline={offline}
                route={route}
                onNavigate={openRoute}
              />
            )}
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
            <ResizeHandle
              column={taskListWidth}
              edge="right"
              label={learning ? 'Resize topics' : 'Resize tasks'}
              onCollapse={() => setTaskListOpen(false)}
            />
          </Column>
          <main
            className={cn(
              contentColumn,
              'bg-background',
              shown(route.kind === 'moxy' || route.kind === 'tasks' || hasDetails, route.kind === 'moxy'),
            )}
          >
            <Conversation entries={snapshot.conversation} offline={offline} onError={setError} paging={live.conversation} />
            <Composer orchestrator={snapshot.orchestrator} running={running} offline={offline} onError={setError} />
          </main>
          <section
            className={cn(contentColumn, 'bg-background', shown(route.kind === 'quota', route.kind === 'quota'))}
            aria-label="Limits"
          >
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
            <section className={cn(contentColumn, 'bg-background', shown(learning, learning && !mobileLearnTopicsOpen))} aria-label="Learn">
              <Learn
                topics={snapshot.learnTopics}
                homeRunning={snapshot.learnHomeRunning}
                revision={snapshot.revision}
                topicId={learning ? (route.topicId ?? null) : null}
                onSelectTopic={selectLearnTopic}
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
        <nav className="grid flex-none grid-cols-5 gap-1 border-t bg-card px-1 pt-1 pb-safe md:hidden" aria-label="Sections">
          <TabButton
            on={route.kind === 'tasks' || hasDetails}
            icon={<ListTodo />}
            label="Tasks"
            onClick={() => openRoute({ kind: 'tasks' })}
          />
          <TabButton on={route.kind === 'quota'} icon={<Gauge />} label="Limits" onClick={() => openRoute({ kind: 'quota' })} />
          <TabButton on={route.kind === 'moxy'} icon={<MessageSquare />} label="Moxy" onClick={() => openRoute({ kind: 'moxy' })} />
          <TabButton on={learning} icon={<BookOpen />} label="Learn" onClick={() => openRoute(learnRoute)} />
          <TabButton
            on={route.kind === 'settings'}
            icon={<SettingsIcon />}
            label="Settings"
            onClick={() => openRoute({ kind: 'settings' })}
          />
        </nav>
      </div>
    </ModelCatalogOffline>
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
      className={cn('font-medium', on && selectedItem)}
      aria-current={on ? 'page' : undefined}
      onClick={onClick}
    >
      {icon}
      {label}
    </Button>
  )
}
