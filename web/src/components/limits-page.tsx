import { RefreshCw } from 'lucide-react'
import { useRef } from 'react'

import type { EngineLimits, Limit } from '@contracts/api'
import { EngineIcon, engineName } from '@/components/engine-icon'
import {
  limitLabel,
  orderedLimits,
  quotaBarClass,
  quotaTone,
  remainingPercent,
  remainingText,
  shortLimitLabel,
} from '@/components/limits-format'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { engineError } from '@/lib/engine-error'
import { clockTime } from '@/lib/format'
import { cn } from '@/lib/utils'

export const CLAUDE_RECHECK_HINT = 'Hold to include Claude (uses a Haiku turn).'

export function RecheckButton({
  offline,
  busy,
  size = 'sm',
  onRefresh,
}: {
  offline: boolean
  busy: boolean
  size?: 'sm' | 'xs'
  onRefresh: (includeClaude: boolean) => void
}) {
  const pressedAt = useRef(0)
  return (
    <Button
      variant="outline"
      size={size}
      className="rounded-full"
      disabled={offline || busy}
      title="Hold to include Claude (uses a Haiku turn)"
      onPointerDown={() => {
        pressedAt.current = Date.now()
      }}
      onClick={() => {
        onRefresh(pressedAt.current > 0 && Date.now() - pressedAt.current >= 500)
        pressedAt.current = 0
      }}
    >
      <RefreshCw className={cn('size-3', busy && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
      {busy ? 'Checking…' : 'Recheck'}
    </Button>
  )
}

export function LimitsPage({
  limits,
  offline,
  busy,
  onRefresh,
}: {
  limits: EngineLimits[]
  offline: boolean
  busy: boolean
  onRefresh: (includeClaude: boolean) => void
}) {
  const hasClaude = limits.some(entry => entry.engine === 'claude')
  return (
    <section className="mx-auto flex w-full max-w-140 flex-col gap-4" aria-label="Engine limits" data-mode="page">
      {offline && (
        <Text as="p" size="xs" tone="faint">
          Offline — showing last known readings.
        </Text>
      )}
      <div>
        <RecheckButton offline={offline} busy={busy} onRefresh={onRefresh} />
      </div>
      <div className="divide-y">
        {limits.map(entry => (
          <PageEngineCard key={entry.engine} entry={entry} offline={offline} />
        ))}
      </div>
      {hasClaude && (
        <Text as="p" size="xs" tone="faint">
          {CLAUDE_RECHECK_HINT}
        </Text>
      )}
    </section>
  )
}

function PageEngineCard({ entry, offline }: { entry: EngineLimits; offline: boolean }) {
  const name = engineName(entry.engine)
  const items = orderedLimits(entry.limits)

  return (
    <article aria-label={`${name} limits`} className="flex flex-col gap-3 py-4 first:pt-0">
      <div className="flex items-center gap-2.5">
        <EngineIcon engine={entry.engine} className="size-4.5" />
        <div className="min-w-0 flex-1">
          <Text as="h2" size="sm" weight="semibold" tone={entry.error ? 'destructive' : 'default'}>
            {name}
          </Text>
          <Text as="div" size="xs" tone="faint" className="tabular-nums">
            Checked{' '}
            {entry.checkedAt ? (
              <time dateTime={entry.checkedAt} title={clockTime(entry.checkedAt)}>
                {clockTime(entry.checkedAt)}
              </time>
            ) : (
              'never'
            )}
          </Text>
        </div>
      </div>
      {entry.error && (
        <Text as="p" size="xs" tone="destructive" className="whitespace-pre-wrap" role="alert">
          {engineError(entry.engine, entry.error)}
        </Text>
      )}
      {items.length > 0 ? (
        <div className="flex flex-col gap-3">
          {items.map(limit => (
            <PageLimitRow key={limit.name} limit={limit} offline={offline} />
          ))}
        </div>
      ) : (
        !entry.error && (
          <Text as="p" size="xs" tone="faint">
            No readings yet. Select Recheck to check this engine.
          </Text>
        )
      )}
    </article>
  )
}

function PageLimitRow({ limit, offline }: { limit: Limit; offline: boolean }) {
  const pct = remainingPercent(limit) ?? 0
  const label = limitLabel(limit.name)
  const shortLabel = shortLimitLabel(limit.name)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Text size="xs" weight="medium">
            {label}
          </Text>
          {limit.stale && <span className="rounded-md bg-warning/12 px-1.5 py-0.5 text-2xs font-medium text-warning">Stale</span>}
        </div>
        <div className="flex shrink-0 items-baseline gap-1">
          <Text
            size="sm"
            weight="semibold"
            tone={quotaTone(limit, offline)}
            className="tabular-nums"
            aria-label={`${shortLabel} limit remaining`}
          >
            {remainingText(limit)}
          </Text>
          <Text size="xs" tone="faint">
            left
          </Text>
        </div>
      </div>
      <div
        role="meter"
        aria-label={`${label} remaining`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-1.5 overflow-hidden rounded-full bg-border dark:bg-muted"
      >
        <div className={cn('h-full rounded-full', quotaBarClass(limit, offline))} style={{ width: `${pct}%` }} />
      </div>
      <Text as="div" size="xs" tone="faint" className="flex flex-wrap items-center gap-x-1.5 tabular-nums">
        <span>Resets {limit.resetsAt ? <time dateTime={limit.resetsAt}>{clockTime(limit.resetsAt)}</time> : 'unknown'}</span>
        {limit.observedAt && (
          <>
            <span aria-hidden="true">·</span>
            <span>
              Observed <time dateTime={limit.observedAt}>{clockTime(limit.observedAt)}</time>
            </span>
          </>
        )}
      </Text>
    </div>
  )
}
