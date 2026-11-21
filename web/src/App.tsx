import { Gauge, ListTodo, MessageSquare, Settings as SettingsIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { TaskDetails } from '@/components/details'
import { Header } from '@/components/header'
import type { Side } from '@/components/header'
import { Learn } from '@/components/learn'
import type { HiddenLearnPane } from '@/components/learn'
import { LimitsPanel } from '@/components/limits'
import { Settings } from '@/components/settings'
import { TaskList } from '@/components/task-list'
import { Button } from '@/components/ui/button'
import { ResizeHandle } from '@/components/ui/resize-handle'
import { Text } from '@/components/ui/text'
import { WorkerDetails } from '@/components/worker-details'
import { useColumnWidth } from '@/hooks/use-column-width'
import type { ColumnWidth } from '@/hooks/use-column-width'
import { useLiveState } from '@/hooks/use-live-state'
import type { Connection } from '@/hooks/use-live-state'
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
  const [side, setSide] = useStoredState<Side>('task-list-side', stored => (stored === 'right' ? 'right' : 'left'))
  const [taskListOpen, setTaskListOpen] = useStoredFlag('task-list-open', true)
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
  const taskListWidth = useColumnWidth('task-list', { initial: 264, min: 200, max: 420 })
  const detailsWidth = useColumnWidth('details', { initial: 400, min: 320, max: 640 })

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(null), ERROR_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [error])

  if (!snapshot || denial) return <Splash connection={connection} denial={denial} />

  const offline = connection === 'offline'
  const running = snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')
  const hasDetails = route.kind === 'task' || route.kind === 'worker'
  const showingDetails = hasDetails && detailsOpen
  const openRoute = (next: Route) => {
    setMobileTaskListOpen(false)
    if (next.kind === 'task' || next.kind === 'worker') setDetailsOpen(true)
    navigate(next)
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
        side={side}
        taskListOpen={taskListOpen}
        onToggleTaskList={() => setTaskListOpen(!taskListOpen)}
        detailsOpen={showingDetails}
        onToggleDetails={() => setDetailsOpen(!detailsOpen)}
      />
      <div className={cn('flex min-h-0 flex-1', side === 'right' && 'flex-row-reverse')}>
        <Column
          className={cn(side === 'left' ? 'border-r' : 'border-l', shown(taskListOpen, mobileTaskListOpen))}
          width={taskListWidth}
          label="Tasks and workers"
        >
          <TaskList tasks={snapshot.tasks} workers={snapshot.workers} route={route} onNavigate={openRoute} />
          {route.kind !== 'quota' && (
            <div className="max-h-1/2 overflow-auto border-t px-1.5 py-2.5 max-md:hidden">
              <LimitsPanel limits={snapshot.limits} offline={offline} onError={setError} />
            </div>
          )}
          <ResizeHandle
            column={taskListWidth}
            edge={side === 'left' ? 'right' : 'left'}
            label="Resize tasks"
            onCollapse={() => setTaskListOpen(false)}
          />
        </Column>
        <main
          className={cn(
            contentColumn,
            'bg-background md:min-w-80',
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
          <LimitsPanel limits={snapshot.limits} offline={offline} onError={setError} />
        </section>
        <Settings
          className={shown(route.kind === 'settings', !mobileTaskListOpen && route.kind === 'settings')}
          snapshot={snapshot}
          offline={offline}
          theme={theme}
          accent={accent}
          side={[side, setSide]}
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
          <Column
            className={cn(side === 'left' ? 'border-l' : 'border-r', shown(detailsOpen, !mobileTaskListOpen))}
            width={detailsWidth}
            label="Details"
          >
            <ResizeHandle
              column={detailsWidth}
              edge={side === 'left' ? 'left' : 'right'}
              label="Resize details"
              onCollapse={() => setDetailsOpen(false)}
            />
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
        'relative min-h-0 flex-none flex-col bg-card md:min-w-40 md:flex-initial max-md:static max-md:w-full! max-md:border-0 max-md:bg-background',
        className,
      )}
      style={{ width: width.width }}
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
