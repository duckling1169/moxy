import { Gauge, ListTodo, MessageSquare, PanelLeft, PanelRight, PanelBottom, Settings as SettingsIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { TaskInspector, WorkerInspector } from '@/components/inspector'
import { ResizeHandle, useColumnWidth } from '@/components/resize-handle'
import type { ColumnWidth } from '@/components/resize-handle'
import { Settings } from '@/components/settings'
import { LimitsPanel } from '@/components/limits'
import { Sidebar } from '@/components/sidebar'
import { LearnPreview } from '@/components/learn-preview'
import type { HiddenLearnPane } from '@/components/learn-preview'
import { PanelToggle } from '@/components/panel-toggle'
import type { Connection } from '@/lib/live'
import { useLiveState } from '@/lib/live'
import type { Selection } from '@/lib/selection'
import { useStoredFlag, useStoredState } from '@/lib/stored'
import { useAccent, useTheme } from '@/lib/theme'
import { composerGutter, contentColumn, errorNote, ghost, mutedText, readingColumn } from '@/lib/styles'
import { cn } from '@/lib/utils'
import { PreviewBanner } from '@/preview/banner'

export type Side = 'left' | 'right'
type MobileTab = 'moxy' | 'tasks' | 'settings' | 'inspect' | 'limits' | 'learn'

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
  const [side, setSide] = useStoredState<Side>('sidebar-side', stored => (stored === 'right' ? 'right' : 'left'))
  const [sidebarOpen, setSidebarOpen] = useStoredFlag('sidebar-open', true)
  const [inspectorOpen, setInspectorOpen] = useStoredFlag('inspector-open', true)
  const sidebarWidth = useColumnWidth('sidebar', 264, 200, 420)
  const inspectorWidth = useColumnWidth('inspector', 400, 320, 640)
  const [selection, setSelection] = useState<Selection | null>(linkedTask ? { kind: 'task', id: linkedTask } : null)
  const [view, setView] = useState<'conversation' | 'settings'>('conversation')
  const [tab, setTab] = useState<MobileTab>(linkedTask ? 'inspect' : sandbox ? 'learn' : 'moxy')
  const [error, setError] = useState<string | null>(null)
  const [learning, setLearning] = useState(sandbox && !linkedTask)

  useEffect(() => {
    if (linkedTask) setInspectorOpen(true)
  }, [linkedTask, setInspectorOpen])

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(null), ERROR_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [error])

  if (!snapshot || denial) return <Splash connection={connection} denial={denial} />

  const offline = connection === 'offline'
  const running = snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')
  const inspecting = !learning && selection !== null && inspectorOpen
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
    setInspectorOpen(true)
    setTab('inspect')
  }
  const back = () => {
    const worker = selection?.kind === 'worker' ? snapshot.workers.find(item => item.id === selection.id) : undefined
    if (worker?.taskId) return setSelection({ kind: 'task', id: worker.taskId })
    setTab('tasks')
  }
  const inspectorProps = {
    revision: snapshot.revision,
    offline,
    onSelect: select,
    onBack: back,
    onClose: () => setInspectorOpen(false),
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
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
        inspectorOpen={inspecting}
        canInspect={!learning && selection !== null}
        onToggleInspector={() => {
          setInspectorOpen(!inspectorOpen)
        }}
        onSettings={() => {
          setView(view === 'settings' ? 'conversation' : 'settings')
        }}
      />
      <div className={cn('flex min-h-0 flex-1', side === 'right' && 'flex-row-reverse')}>
        <Column
          className={cn(side === 'left' ? 'border-r' : 'border-l', shown(sidebarOpen, tab === 'tasks'))}
          width={sidebarWidth}
          label="Tasks and workers"
        >
          <Sidebar tasks={snapshot.tasks} workers={snapshot.workers} selection={selection} onSelect={select} />
          <div className="max-h-[48%] overflow-auto border-t px-1.5 py-2.5 max-md:hidden">
            <LimitsPanel limits={snapshot.limits} offline={offline} onError={setError} />
          </div>
          <ResizeHandle
            column={sidebarWidth}
            edge={side === 'left' ? 'right' : 'left'}
            label="Resize tasks"
            onCollapse={() => setSidebarOpen(false)}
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
            <LearnPreview orchestrator={snapshot.orchestrator} hidden={learnHidden} onHide={setLearnHidden} />
          </section>
        )}
        {selection && !learning && (
          <Column
            className={cn(side === 'left' ? 'border-l' : 'border-r', shown(inspectorOpen, tab === 'inspect'))}
            width={inspectorWidth}
            label="Inspector"
          >
            <ResizeHandle
              column={inspectorWidth}
              edge={side === 'left' ? 'left' : 'right'}
              label="Resize inspector"
              onCollapse={() => setInspectorOpen(false)}
            />
            {selection.kind === 'task' ? (
              <TaskInspector id={selection.id} {...inspectorProps} />
            ) : (
              <WorkerInspector id={selection.id} {...inspectorProps} />
            )}
          </Column>
        )}
      </div>
      <nav
        className="grid flex-none grid-cols-4 border-t bg-card pt-1 pb-[max(4px,var(--app-bottom-inset,var(--app-safe-bottom)))] md:hidden"
        aria-label="Sections"
      >
        <TabButton on={tab === 'moxy' || tab === 'learn'} icon={<MessageSquare />} label="Moxy" onClick={home} />
        <TabButton on={tab === 'tasks' || tab === 'inspect'} icon={<ListTodo />} label="Tasks" onClick={() => setTab('tasks')} />
        <TabButton on={tab === 'limits'} icon={<Gauge />} label="Limits" onClick={() => setTab('limits')} />
        <TabButton on={tab === 'settings'} icon={<SettingsIcon />} label="Settings" onClick={() => setTab('settings')} />
      </nav>
    </div>
  )
}

function Header({
  host,
  connection,
  learnPreview,
  learning,
  learnHidden,
  onToggleLearn,
  onMoxy,
  onLearn,
  side,
  sidebarOpen,
  onToggleSidebar,
  inspectorOpen,
  canInspect,
  onToggleInspector,
  onSettings,
}: {
  host: string
  connection: Connection
  learnPreview: boolean
  learning: boolean
  learnHidden: HiddenLearnPane
  onToggleLearn: (pane: 'map' | 'chat') => void
  onMoxy: () => void
  onLearn: () => void
  side: Side
  sidebarOpen: boolean
  onToggleSidebar: () => void
  inspectorOpen: boolean
  canInspect: boolean
  onToggleInspector: () => void
  onSettings: () => void
}) {
  const offline = connection === 'offline'
  const reconnecting = connection === 'reconnecting'
  const hostTip = offline ? `${host} is offline` : reconnecting ? `Reconnecting to ${host}` : host
  const sidebarToggle = (
    <PanelToggle className="max-md:hidden" label={sidebarOpen ? 'Hide tasks' : 'Show tasks'} on={sidebarOpen} onClick={onToggleSidebar}>
      {side === 'left' ? <PanelLeft /> : <PanelRight />}
    </PanelToggle>
  )
  const inspectorToggle = (
    <PanelToggle
      className="max-md:hidden"
      label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
      on={inspectorOpen}
      disabled={!canInspect}
      onClick={onToggleInspector}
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
        onClick={onMoxy}
      >
        Moxy
      </button>
      {learnPreview && (
        <button
          className={cn(ghost, 'px-2 text-sm', !learning && 'text-muted-foreground')}
          type="button"
          aria-current={learning || undefined}
          onClick={onLearn}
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
        {side === 'left' ? sidebarToggle : inspectorToggle}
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
        {side === 'left' ? inspectorToggle : sidebarToggle}
      </div>
      <PanelToggle className="max-md:hidden" label="Settings" onClick={onSettings}>
        <SettingsIcon />
      </PanelToggle>
    </header>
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
