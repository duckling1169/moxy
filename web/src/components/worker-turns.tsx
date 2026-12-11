import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import type { Turn, Worker } from '@contracts/api'
import { Markdown } from '@/components/markdown'
import { ModelLabel } from '@/components/model-label'
import { Button } from '@/components/ui/button'
import { Clamped } from '@/components/ui/clamped'
import { CopyButton } from '@/components/ui/copy-button'
import { Disclosure } from '@/components/ui/disclosure'
import { Elapsed } from '@/components/ui/elapsed'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { WorkerIcon } from '@/components/worker-icon'
import { engineError } from '@/lib/engine-error'
import { clockTime } from '@/lib/format'
import { STATUS_LABELS } from '@/lib/status'
import { stack, working } from '@/lib/styles'
import { cn } from '@/lib/utils'

const PROMPT_LINES = 3
const PROMPT_CHARS = 200
const TOGGLE = 'max-md:min-h-11 max-md:px-1'

function choiceOf(turn: Turn | undefined): string {
  return `${turn?.model ?? ''}|${turn?.effort ?? ''}`
}

export function WorkerTurns({ worker, turns, onError }: { worker: Worker; turns: Turn[]; onError: (message: string) => void }) {
  const [toggled, setToggled] = useState<Record<number, boolean>>({})
  const latest = turns.at(-1)?.number
  return (
    <div className="flex flex-col divide-y">
      {[...turns].reverse().map(turn => {
        const open = toggled[turn.number] ?? turn.number === latest
        const previous = turns.find(item => item.number === turn.number - 1)
        return (
          <section key={turn.number} data-testid={`worker-turn-${turn.number}`} className="py-1 first:pt-0 last:pb-0">
            <TurnHeader
              turn={turn}
              engine={worker.engine}
              showModel={Boolean(previous) && choiceOf(previous) !== choiceOf(turn)}
              open={open}
              onToggle={() => setToggled({ ...toggled, [turn.number]: !open })}
            />
            {open && <TurnBody turn={turn} worker={worker} latest={turn.number === latest} onError={onError} />}
          </section>
        )
      })}
    </div>
  )
}

function TurnHeader({
  turn,
  engine,
  showModel,
  open,
  onToggle,
}: {
  turn: Turn
  engine: Worker['engine']
  showModel: boolean
  open: boolean
  onToggle: () => void
}) {
  const settled = turn.status === 'completed' || turn.status === 'in_progress'
  return (
    <Button variant="ghost" className="w-full gap-1.5 py-1 max-md:min-h-11" aria-expanded={open} onClick={onToggle}>
      <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />
      <Text size="xs" tone="muted" weight="semibold" className="tabular-nums">
        Turn {turn.number} · {clockTime(turn.startedAt)}
      </Text>
      {showModel && (
        <Text size="xs" tone="faint" className="min-w-0 truncate">
          · <ModelLabel choice={{ engine, model: turn.model, effort: turn.effort }} />
        </Text>
      )}
      {!settled && (
        <Text size="xs" tone={turn.status === 'failed' ? 'destructive' : 'faint'}>
          · {STATUS_LABELS[turn.status]}
        </Text>
      )}
    </Button>
  )
}

function Prompt({ turn, why }: { turn: Turn; why: string }) {
  const [full, setFull] = useState(false)
  const summary = turn.number === 1 && why ? why : turn.input
  const swaps = summary !== turn.input
  const long = swaps || turn.input.length > PROMPT_CHARS || turn.input.split('\n').length > PROMPT_LINES
  const openLabel = swaps ? 'Full brief' : 'Show more'
  const label = turn.sender === 'user' ? 'You' : 'Prompt'
  return (
    <div>
      <SectionTitle as="div" className="mb-1">
        {label}
      </SectionTitle>
      <Text as="div" tone="muted" className={cn(!full && 'line-clamp-3')}>
        <Markdown text={full ? turn.input : summary} />
      </Text>
      {long && (
        <Button variant="link" size="sm" className={cn('-mx-2 mt-0.5', TOGGLE)} aria-expanded={full} onClick={() => setFull(!full)}>
          {full ? 'Show less' : openLabel}
        </Button>
      )}
    </div>
  )
}

function TurnBody({ turn, worker, latest, onError }: { turn: Turn; worker: Worker; latest: boolean; onError: (message: string) => void }) {
  const running = turn.status === 'in_progress'
  return (
    <div className={cn(stack, 'gap-3 pt-1 pb-3')}>
      <Prompt turn={turn} why={worker.why} />
      {turn.output && (
        <div>
          <div className="mb-1 flex items-center gap-1.5">
            <SectionTitle as="div">Response</SectionTitle>
            <CopyButton text={turn.output} label="Copy response" onError={onError} />
          </div>
          <Clamped heightClass="line-clamp-3" buttonClass={TOGGLE}>
            <Markdown text={turn.output} onError={onError} />
          </Clamped>
        </div>
      )}
      {running && (
        <div className={stack}>
          <div className={working} role="status">
            <WorkerIcon engine={worker.engine} running small />
            <span>
              Working · <Elapsed from={turn.startedAt} />
            </span>
          </div>
        </div>
      )}
      {turn.diagnostics?.stopReason && (
        <Text as="div" size="xs" tone="muted">
          Stop reason: {turn.diagnostics.stopReason}
        </Text>
      )}
      {Boolean(turn.diagnostics?.warnings.length) && (
        <Text as="div" size="xs" tone="muted" className="whitespace-pre-wrap break-words">
          {turn.diagnostics?.warnings.join('\n')}
        </Text>
      )}
      {turn.error && (
        <Disclosure label="Error details" defaultOpen={!latest}>
          <Text as="div" tone={turn.status === 'failed' ? 'destructive' : 'faint'} className="whitespace-pre-wrap wrap-anywhere">
            {engineError(worker.engine, turn.error)}
          </Text>
        </Disclosure>
      )}
      {!turn.output && !turn.error && !running && (
        <Text as="div" tone="faint">
          {STATUS_LABELS[turn.status]}
        </Text>
      )}
    </div>
  )
}
