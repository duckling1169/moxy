import { createRoot } from 'react-dom/client'
import './app.css'
import { ReplyText } from '@/components/reply-text'
import type { OrchestratorTurn } from '@contracts/api'
import { KINDS, type Kind, type Style } from './samples'
import './tuned.css'

const turn = (output: string): OrchestratorTurn => ({
  id: 1, engine: 'claude' as never, retried: false, recovery: null, model: 'sonnet', effort: 'medium',
  status: 'completed' as never, output, error: null, startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T10:01:00Z',
})

const params = new URLSearchParams(location.search)
const kind = (params.get('kind') ?? 'ack') as Kind
const data = KINDS[kind]

function Panel({ label, style, tuned }: { label: string; style: Style; tuned: boolean }) {
  return (
    <section className="min-w-0 rounded-xl border bg-background p-3">
      <div className="mb-3 border-b pb-2 font-mono text-2xs text-muted-foreground">{label}</div>
      <div className={`group/turn flex min-w-0 flex-col gap-1 ${tuned ? 'chat-tuned' : ''}`}>
        <ReplyText turn={turn(data.styles[style])} onError={() => {}} />
      </div>
    </section>
  )
}

function UserBubble() {
  if (!data.user) return null
  return <div className="mb-3 ml-auto max-w-5/6 rounded-xl bg-accent px-3.5 py-2 whitespace-pre-wrap">{data.user}</div>
}

function Page() {
  return (
    <div className="mx-auto max-w-[1000px] p-3">
      <h1 className="mb-3 text-base font-semibold">{data.title}</h1>
      <UserBubble />
      <div className="grid gap-3 md:grid-cols-3">
        <Panel label="A · current (plain paragraphs)" style="A" tuned={false} />
        <Panel label="B · light · current CSS" style="B" tuned={false} />
        <Panel label="C · structured · current CSS" style="C" tuned={false} />
        <div className="hidden md:block" />
        <Panel label="B · light · TUNED CSS" style="B" tuned />
        <Panel label="C · structured · TUNED CSS" style="C" tuned />
      </div>
    </div>
  )
}

document.documentElement.classList.add('dark')
document.body.style.overflow = 'auto'
document.documentElement.style.overflow = 'auto'
document.documentElement.style.height = 'auto'
document.body.style.height = 'auto'
createRoot(document.getElementById('app')!).render(<Page />)
