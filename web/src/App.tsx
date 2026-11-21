import { Gauge, ListTodo, MessageSquare, Settings as SettingsIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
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
import { ResizeHandle } from '@/components/ui/resize-handle'
import { WorkerDetails } from '@/components/worker-details'
import { useColumnWidth } from '@/hooks/use-column-width'
import type { ColumnWidth } from '@/hooks/use-column-width'
import { useLiveState } from '@/hooks/use-live-state'
import type { Connection } from '@/hooks/use-live-state'
import { useStoredFlag, useStoredState } from '@/hooks/use-stored-state'
import type { Selection } from '@/lib/selection'
import { composerGutter, contentColumn, errorNote, ghost, readingColumn } from '@/lib/styles'
import { useAccent, useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { PreviewBanner } from '@/preview/banner'

type MobileTab = 'moxy' | 'tasks' | 'settings' | 'details' | 'limits' | 'learn'

const ERROR_SHOWN_MS = 6000
const sandbox = import.meta.env.MODE === 'sandbox'

export function App() {
  const { snapshot, connection, denial } = useLiveState()
  const [linkedTask] = useState(() => {
    const id = new URLSearchParams(window.location.search).get('task')
    return id && /^[\w-]{1,128}$/.test(id) ? id : null
  })
  const [learnPreview] = useState(() => sandbox || new URLSearchParams(window.location.search).get('preview') === 'learn')
  const theme = useTheme(learnPreview)
  const accent = useAccent()
  const [learnHidden, setLearnHidden] = useStoredState<HiddenLearnPane>('preview:learn:hidden', value =>
    value === 'map' || value === 'chat' ? value : '',
  )
  const [side, setSide] = useStoredState<Side>('task-list-side', stored => (stored === 'right' ? 'right' : 'left'))
  const [taskListOpen, setTaskListOpen] = useStoredFlag('task-list-open', true)
  const [detailsOpen, setDetailsOpen] = useStoredFlag('details-open', true)
  const taskListWidth = useColumnWidth('task-list', 264, 200, 420)
  const detailsWidth = useColumnWidth('details', 400, 320, 640)
  const [selection, setSelection] = useState<Selection | null>(linkedTask ? { kind: 'task', id: linkedTask } : null)
  const [view, setView] = useState<'conversation' | 'settings'>('conversation')
  const [tab, setTab] = useState<MobileTab>(linkedTask ? 'details' : sandbox ? 'learn' : 'moxy')
  const [error, setError] = useState<string | null>(null)
  const [learning, setLearning] = useState(sandbox && !linkedTask)

  useEffect(() => {
    if (linkedTask) setDetailsOpen(true)
  }, [linkedTask, setDetailsOpen])

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(null), ERROR_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [error])

  if (!snapshot || denial) return <Splash connection={connection} denial={denial} />

  const offline = connection === 'offline'
  const running = snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')
  const showingDetails = !learning && selection !== null && detailsOpen
  const home = () => {
    setLearning(false)
    setSelection(null)
    setView('conversation')
    setTab('moxy')
  }
  const select = (next: Selection) => {
    setLearning(false)
    setView('conversation')
    setSelection(next)
    setDetailsOpen(true)
    setTab('details')
  }
  const back = () => {
    const worker = selection?.kind === 'worker' ? snapshot.workers.find(item => item.id === selection.id) : undefined
    if (worker?.taskId) return setSelection({ kind: 'task', id: worker.taskId })
    setTab('tasks')
  }
  const detailsProps = {
    revision: snapshot.revision,
    offline,
    onSelect: select,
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
        learnPreview={learnPreview}
        learning={learning && view === 'conversation'}
        learnHidden={learnHidden}
        onToggleLearn={pane => setLearnHidden(learnHidden === pane ? '' : pane)}
        onMoxy={home}
        onLearn={() => {
          setLearning(true)
          setView('conversation')
          setTab('learn')
        }}
        side={side}
        taskListOpen={taskListOpen}
        onToggleTaskList={() => setTaskListOpen(!taskListOpen)}
        detailsOpen={showingDetails}
        canShowDetails={!learning && selection !== null}
        onToggleDetails={() => setDetailsOpen(!detailsOpen)}
        onSettings={() => setView(view === 'settings' ? 'conversation' : 'settings')}
      />
      <div className={cn('flex min-h-0 flex-1', side === 'right' && 'flex-row-reverse')}>
        <Column
          className={cn(side === 'left' ? 'border-r' : 'border-l', shown(taskListOpen, tab === 'tasks'))}
          width={taskListWidth}
          label="Tasks and workers"
        >
          <TaskList tasks={snapshot.tasks} workers={snapshot.workers} selection={selection} onSelect={select} />
          <div className="max-h-[48%] overflow-auto border-t px-1.5 py-2.5 max-md:hidden">
            <LimitsPanel limits={snapshot.limits} offline={offline} onError={setError} />
          </div>
          <ResizeHandle
            column={taskListWidth}
            edge={side === 'left' ? 'right' : 'left'}
            label="Resize tasks"
            onCollapse={() => setTaskListOpen(false)}
          />
        </Column>
        <main className={cn(contentColumn, 'bg-background md:min-w-80', shown(view === 'conversation' && !learning, tab === 'moxy'))}>
          <Conversation entries={snapshot.conversation} offline={offline} onError={setError} />
          {error && !sandbox && (
            <div className={cn(composerGutter, 'pt-1.5')} role="alert">
              <div className={cn(readingColumn, errorNote)}>{error}</div>
            </div>
          )}
          <Composer orchestrator={snapshot.orchestrator} running={running} offline={offline} onError={setError} />
        </main>
        <section className={cn(contentColumn, 'overflow-auto px-4 py-4.5', shown(false, tab === 'limits'))} aria-label="Limits">
          <LimitsPanel limits={snapshot.limits} offline={offline} onError={setError} />
        </section>
        <Settings
          className={shown(view === 'settings', tab === 'settings')}
          snapshot={snapshot}
          offline={offline}
          theme={theme}
          accent={accent}
          side={[side, setSide]}
        />
        {learnPreview && (
          <section
            className={cn(contentColumn, 'bg-background', shown(learning && view === 'conversation', tab === 'learn'))}
            aria-label="Learn preview"
          >
            <Learn orchestrator={snapshot.orchestrator} hidden={learnHidden} onHide={setLearnHidden} />
          </section>
        )}
        {selection && !learning && (
          <Column
            className={cn(side === 'left' ? 'border-l' : 'border-r', shown(detailsOpen, tab === 'details'))}
            width={detailsWidth}
            label="Details"
          >
            <ResizeHandle
              column={detailsWidth}
              edge={side === 'left' ? 'left' : 'right'}
              label="Resize details"
              onCollapse={() => setDetailsOpen(false)}
            />
            {selection.kind === 'task' ? (
              <TaskDetails id={selection.id} {...detailsProps} />
            ) : (
              <WorkerDetails id={selection.id} {...detailsProps} />
            )}
          </Column>
        )}
      </div>
      <nav
        className="grid flex-none grid-cols-4 border-t bg-card pt-1 pb-[max(4px,var(--app-bottom-inset,var(--app-safe-bottom)))] md:hidden"
        aria-label="Sections"
      >
        <TabButton on={tab === 'moxy' || tab === 'learn'} icon={<MessageSquare />} label="Moxy" onClick={home} />
        <TabButton on={tab === 'tasks' || tab === 'details'} icon={<ListTodo />} label="Tasks" onClick={() => setTab('tasks')} />
        <TabButton on={tab === 'limits'} icon={<Gauge />} label="Limits" onClick={() => setTab('limits')} />
        <TabButton on={tab === 'settings'} icon={<SettingsIcon />} label="Settings" onClick={() => setTab('settings')} />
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
        'relative min-h-0 flex-none flex-col bg-card md:min-w-40 md:flex-[0_1_auto] max-md:static max-md:w-full! max-md:border-0 max-md:bg-background',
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
    <button
      className={cn(
        ghost,
        'min-h-12 flex-col justify-center gap-0.5 rounded-none text-2xs text-faint hover:bg-transparent [&_svg]:size-5',
        on && 'text-foreground',
      )}
      type="button"
      aria-current={on || undefined}
      onClick={onClick}
    >
      {icon}
      {label}
    </button>
  )
}

function Splash({ connection, denial }: { connection: Connection; denial: string | null }) {
  return (
    <div className="grid h-full place-items-center px-4 text-center text-sm text-faint">
      {denial ? <p role="alert">{denial}</p> : connection === 'offline' ? 'Moxy is not reachable.' : 'Connecting to Moxy…'}
    </div>
  )
}
