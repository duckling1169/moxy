import { Gauge, ListTodo, MessageSquare, PanelLeft, PanelRight, Settings as SettingsIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { TaskInspector, WorkerInspector } from '@/components/inspector'
import { ResizeHandle, useColumnWidth } from '@/components/resize-handle'
import type { ColumnWidth } from '@/components/resize-handle'
import { Settings } from '@/components/settings'
import { Quota } from '@/components/quota'
import { Sidebar } from '@/components/sidebar'
import { LearnList } from '@/components/learn-list'
import { LearnPane } from '@/components/learn-preview'
import { samples } from '@/components/learn-preview-data'
import type { PreviewTrack } from '@/components/learn-preview-data'
import type { Connection } from '@/lib/live'
import { useLiveState } from '@/lib/live'
import type { Selection } from '@/lib/selection'
import { useStoredFlag, useStoredState } from '@/lib/stored'
import { useTheme } from '@/lib/theme'
import { composerGutter, ghost, readingColumn } from '@/lib/styles'
import { cn } from '@/lib/utils'
import { PreviewBanner } from '@/preview/banner'

export type Side = 'left' | 'right'
type MobileTab = 'moxy' | 'tasks' | 'settings' | 'inspect' | 'quota' | 'learn'

const ERROR_SHOWN_MS = 6000
const sandbox = import.meta.env.MODE === 'sandbox'

export function App() {
  const { snapshot, connection, denial } = useLiveState()
  const [linkedTask] = useState(() => {
    const id = new URLSearchParams(window.location.search).get('task')
    return id && /^[\w-]{1,128}$/.test(id) ? id : null
  })
  const theme = useTheme()
  const [side, setSide] = useStoredState<Side>('sidebar-side', stored => (stored === 'right' ? 'right' : 'left'))
  const [sidebarOpen, setSidebarOpen] = useStoredFlag('sidebar-open', true)
  const [inspectorOpen, setInspectorOpen] = useStoredFlag('inspector-open', true)
  const sidebarWidth = useColumnWidth('sidebar', 264, 200, 420)
  const inspectorWidth = useColumnWidth('inspector', 400, 320, 640)
  const [selection, setSelection] = useState<Selection | null>(linkedTask ? { kind: 'task', id: linkedTask } : null)
  const [view, setView] = useState<'conversation' | 'settings'>('conversation')
  const [tab, setTab] = useState<MobileTab>(linkedTask ? 'inspect' : sandbox ? 'learn' : 'moxy')
  const [error, setError] = useState<string | null>(null)
  const [learnPreview] = useState(() => sandbox || new URLSearchParams(window.location.search).get('preview') === 'learn')
  const [learnTrack, setLearnTrack] = useState<string | null>(null)
  const [learnTracks, setLearnTracks] = useState<PreviewTrack[]>([])
  const [learnSessions, setLearnSessions] = useState<string[]>([])
  const [focus, setFocus] = useState(false)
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
  const running = snapshot.conversation.some(entry => entry.type === 'moxy' && entry.turn.status === 'running')
  const inspecting = !learning && selection !== null && inspectorOpen
  const activeLearn = [...samples, ...learnTracks].find(track => track.id === (learnTrack === 'review' ? 'bayes' : learnTrack))
  const selectLearn = (id: string) => {
    setLearnSessions(current => (current.includes(id) ? current : [...current, id]))
    setLearnTrack(id)
    setLearning(true)
    setSelection(null)
    setView('conversation')
    setTab('learn')
  }
  const home = () => {
    setLearning(false)
    setLearnTrack(null)
    setSelection(null)
    setFocus(false)
    setView('conversation')
    setTab('moxy')
  }
  const select = (next: Selection) => {
    setLearnTrack(null)
    setLearning(false)
    setFocus(false)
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
    <div className={cn('flex h-full flex-col', learnPreview && 'dark bg-background text-foreground')} data-offline={offline || undefined}>
      {sandbox && <PreviewBanner error={error} />}
      <Header
        host={snapshot.host}
        connection={connection}
        learnPreview={learnPreview}
        learning={learning && view === 'conversation'}
        onMoxy={home}
        onLearn={() => {
          setLearning(true)
          setLearnTrack(null)
          setFocus(false)
          setView('conversation')
          setTab('learn')
        }}
        side={side}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
        inspectorOpen={inspecting}
        canInspect={!learning && selection !== null}
        onToggleInspector={() => {
          if (inspectorOpen) setFocus(false)
          setInspectorOpen(!inspectorOpen)
        }}
        onSettings={() => {
          setFocus(false)
          setView(view === 'settings' ? 'conversation' : 'settings')
        }}
      />
      <div className={cn('flex min-h-0 flex-1', side === 'right' && 'flex-row-reverse')}>
        <Column
          className={cn(side === 'left' ? 'border-r' : 'border-l', shown(sidebarOpen && !(learning && focus), tab === 'tasks'))}
          width={sidebarWidth}
          label="Tasks and workers"
        >
          <Sidebar
            tasks={snapshot.tasks}
            workers={snapshot.workers}
            selection={selection}
            onSelect={select}
            learnTracks={learnPreview ? [...samples, ...learnTracks] : []}
            selectedLearn={learning ? learnTrack : null}
            onSelectLearn={selectLearn}
          />
          <div className="max-h-[48%] overflow-auto border-t px-1.5 py-2.5 max-md:hidden">
            <Quota quota={snapshot.quota} offline={offline} onError={setError} />
          </div>
          <ResizeHandle
            column={sidebarWidth}
            edge={side === 'left' ? 'right' : 'left'}
            label="Resize tasks"
            onCollapse={() => setSidebarOpen(false)}
          />
        </Column>
        <main
          className={cn('min-w-0 flex-1 flex-col bg-background md:min-w-80', shown(view === 'conversation' && !learning, tab === 'moxy'))}
        >
          <Conversation entries={snapshot.conversation} offline={offline} onError={setError} />
          {error && !sandbox && (
            <div className={cn(composerGutter, 'pt-1.5')} role="alert">
              <div className={cn(readingColumn, 'text-xs text-destructive')}>{error}</div>
            </div>
          )}
          <Composer leader={snapshot.leader} running={running} offline={offline} onError={setError} />
        </main>
        <section className={cn('min-w-0 flex-1 flex-col overflow-auto px-4 py-4.5', shown(false, tab === 'quota'))} aria-label="Quota">
          <Quota quota={snapshot.quota} offline={offline} onError={setError} />
        </section>
        <Settings
          className={shown(view === 'settings', tab === 'settings')}
          snapshot={snapshot}
          offline={offline}
          theme={theme}
          side={[side, setSide]}
        />
        {learnPreview && (
          <section
            className={cn('min-w-0 flex-1 flex-col bg-background', shown(learning && view === 'conversation', tab === 'learn'))}
            aria-label="Learn preview"
          >
            {learnSessions.map(id => {
              const track = [...samples, ...learnTracks].find(item => item.id === (id === 'review' ? 'bayes' : id))
              return (
                track && (
                  <div key={id} className={cn('min-h-0 flex-1 flex-col', id === learnTrack ? 'flex' : 'hidden')}>
                    <LearnPane
                      track={track}
                      leader={snapshot.leader}
                      review={id === 'review'}
                      focus={focus}
                      onFocus={() => setFocus(!focus)}
                      onBack={() => {
                        setLearnTrack(null)
                        setFocus(false)
                      }}
                    />
                  </div>
                )
              )
            })}
            <div className={cn('min-h-0 flex-1 flex-col', activeLearn ? 'hidden' : 'flex')}>
              <LearnList
                tracks={learnTracks}
                onCreate={track => setLearnTracks([...learnTracks, track])}
                selected={learnTrack}
                onSelect={selectLearn}
              />
            </div>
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
        <TabButton on={tab === 'quota'} icon={<Gauge />} label="Quota" onClick={() => setTab('quota')} />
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
    <PanelToggle label={sidebarOpen ? 'Hide tasks' : 'Show tasks'} on={sidebarOpen} onClick={onToggleSidebar}>
      {side === 'left' ? <PanelLeft /> : <PanelRight />}
    </PanelToggle>
  )
  const inspectorToggle = (
    <PanelToggle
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
      {side === 'left' && sidebarToggle}
      {side === 'right' && inspectorToggle}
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
      <span className="inline-flex items-center gap-1.5 px-1 text-xs text-muted-foreground" title={hostTip}>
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
      {side === 'left' && inspectorToggle}
      {side === 'right' && sidebarToggle}
      <button className={panelToggle(false)} type="button" aria-label="Settings" title="Settings" onClick={onSettings}>
        <SettingsIcon />
      </button>
    </header>
  )
}

function PanelToggle({
  label,
  on,
  disabled,
  onClick,
  children,
}: {
  label: string
  on: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      className={panelToggle(on)}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function panelToggle(on: boolean): string {
  return cn(ghost, 'p-1.25 text-faint max-md:hidden [&_svg]:size-4', on && 'text-muted-foreground')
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
