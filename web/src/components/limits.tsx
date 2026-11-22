import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import type { EngineLimits, Limit } from '@contracts/api'
import { EngineIcon, engineName } from '@/components/engine-icon'
import { Button } from '@/components/ui/button'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { clockTime } from '@/lib/format'
import { cn } from '@/lib/utils'

const CELL = 'px-1 py-1.75 text-left align-middle font-normal'
const HEAD = 'px-0.5 pt-0 pb-1 text-left align-bottom text-2xs font-medium text-faint'
const REMAINING = 'px-0.5 text-right whitespace-nowrap tabular-nums'

export type LimitsMode = 'compact' | 'page'

function compactSummary(limits: EngineLimits[], offline: boolean): string {
  return limits
    .map(entry => {
      const fiveHour = entry.limits.find(item => item.name === '5h')
      return `${engineName(entry.engine).slice(0, 3)} ${remaining(fiveHour, offline)}`
    })
    .join(' · ')
}

export function LimitsPanel({
  limits,
  offline,
  onError,
  mode = 'page',
  open = true,
  onToggle,
}: {
  limits: EngineLimits[]
  offline: boolean
  onError: (message: string) => void
  mode?: LimitsMode
  open?: boolean
  onToggle?: () => void
}) {
  const [refreshing, setRefreshing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = async (entry: EngineLimits) => {
    setRefreshing(entry.engine)
    setError(null)
    try {
      await api.refreshLimits(entry.engine)
    } catch (error) {
      const message = errorMessage(error)
      setError(message)
      onError(message)
    } finally {
      setRefreshing(null)
    }
  }
  const expanded = mode === 'page' || open
  return (
    <section className={cn('text-xs', mode === 'page' && 'mx-auto w-full max-w-140')} aria-label="Engine limits" data-mode={mode}>
      {mode === 'compact' && onToggle ? (
        <Button variant="ghost" className="w-full px-1.5 py-1" aria-expanded={expanded} onClick={onToggle}>
          <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', expanded && 'rotate-90')} aria-hidden="true" />
          <SectionTitle as="span">Limits</SectionTitle>
          {!expanded && (
            <Text size="2xs" tone="faint" className="ml-auto truncate tabular-nums">
              {compactSummary(limits, offline)}
            </Text>
          )}
        </Button>
      ) : (
        <SectionTitle className="px-1.5 pb-1.5">Limits</SectionTitle>
      )}
      {expanded && (
        <>
          {error && (
            <Text as="div" size="xs" tone="destructive" className="whitespace-pre-wrap" role="alert">
              {error}
            </Text>
          )}
          <table className="w-full table-fixed border-collapse" aria-label="Engine limits">
            <colgroup>
              <col />
              <col className="w-18" />
              <col className="w-9" />
              <col className="w-9" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={HEAD}>
                  Engine
                </th>
                <th scope="col" className={cn(HEAD, 'whitespace-nowrap')}>
                  Last checked
                </th>
                <th scope="col" className={cn(HEAD, REMAINING)}>
                  5h left
                </th>
                <th scope="col" className={cn(HEAD, REMAINING)}>
                  7d left
                </th>
              </tr>
            </thead>
            {limits.map(entry => {
              const name = engineName(entry.engine)
              const extraLimits = entry.limits.filter(limit => limit.name !== '5h' && limit.name !== 'week')
              return (
                <tbody key={entry.engine}>
                  <tr aria-label={`${name} limits`}>
                    <th scope="row" className={cn(CELL, 'pr-0')}>
                      <div className="flex items-center gap-0.5 text-2xs">
                        <EngineIcon engine={entry.engine} className="size-3" />
                        <Text
                          size="2xs"
                          tone={entry.error ? 'destructive' : 'default'}
                          className={cn(entry.error && 'whitespace-pre-wrap')}
                          title={entry.error ?? undefined}
                          aria-description={entry.error ?? undefined}
                        >
                          {name}
                        </Text>
                      </div>
                    </th>
                    <td className={CELL}>
                      <div className="grid justify-items-start gap-px text-2xs leading-tight">
                        <time
                          className="whitespace-nowrap"
                          dateTime={entry.checkedAt ?? undefined}
                          title={entry.checkedAt ? clockTime(entry.checkedAt) : 'never'}
                        >
                          {entry.checkedAt ? clockTime(entry.checkedAt) : 'never'}
                        </time>
                        <Button
                          variant="text"
                          size="inline"
                          className="text-2xs leading-tight max-md:min-h-0"
                          disabled={offline || entry.busy || refreshing !== null}
                          onClick={() => void refresh(entry)}
                          aria-label={`Recheck ${name} limits`}
                          title={entry.engine === 'claude' ? 'Uses one small Haiku turn' : `Recheck ${name} limits`}
                        >
                          {entry.busy || refreshing === entry.engine ? 'Checking…' : 'Recheck'}
                        </Button>
                      </div>
                    </td>
                    {['5h', 'week'].map(limitName => {
                      const limit = entry.limits.find(item => item.name === limitName)
                      const label = limitName === 'week' ? '7d' : '5h'
                      return (
                        <td
                          className={cn(CELL, REMAINING, 'text-2xs')}
                          key={limitName}
                          aria-label={`${label} limit remaining`}
                          title={observation(limit)}
                        >
                          {remaining(limit, offline)}
                        </td>
                      )
                    })}
                  </tr>
                  {extraLimits.length > 0 && (
                    <tr>
                      <td colSpan={4} className={cn(CELL, 'text-2xs wrap-anywhere [&>span+span]:ml-2')}>
                        {extraLimits.map(limit => (
                          <span key={limit.name} title={observation(limit)}>
                            {limit.name}: {remaining(limit, offline)} left
                          </span>
                        ))}
                      </td>
                    </tr>
                  )}
                </tbody>
              )
            })}
          </table>
          {limits.some(entry => entry.engine === 'claude') && (
            <Text as="div" size="2xs" tone="faint" className="px-1 py-0.75">
              Claude is checked only when you press Recheck (uses one small Haiku turn).
            </Text>
          )}
        </>
      )}
    </section>
  )
}

function remaining(limit: Limit | undefined, offline: boolean): string {
  return offline || !limit ? '—' : `${Math.round(100 - limit.usedPercent)}%`
}

function observation(limit: Limit | undefined): string {
  if (!limit) return 'No limit reading available'
  return `Resets ${limit.resetsAt ? clockTime(limit.resetsAt) : 'unknown'} · ${limit.stale ? 'Stale reading · ' : ''}${limit.observedAt ? `Observed ${clockTime(limit.observedAt)}` : 'Observation time unavailable'}`
}
