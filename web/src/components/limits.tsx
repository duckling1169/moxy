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

export function LimitsPanel({
  limits,
  offline,
  onError,
}: {
  limits: EngineLimits[]
  offline: boolean
  onError: (message: string) => void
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
  return (
    <section className="text-xs" aria-label="Engine limits">
      <SectionTitle className="px-1.5 pb-1.5">Limits</SectionTitle>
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
