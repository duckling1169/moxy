import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import type { EngineLimits } from '@contracts/api'
import { EngineIcon, engineName } from '@/components/engine-icon'
import { observation, quotaTone, remainingText, shortLimitLabel } from '@/components/limits-format'
import { LimitsPage } from '@/components/limits-page'
import { Button } from '@/components/ui/button'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/api'
import { engineError } from '@/lib/engine-error'
import { errorMessage } from '@/lib/errors'
import { clockTime, shortClockTime } from '@/lib/format'
import { cn } from '@/lib/utils'

const CELL = 'px-1 py-1.75 text-left align-middle font-normal'
const HEAD = 'px-0.5 pt-0 pb-1 text-left align-bottom text-2xs font-medium text-faint'
const REMAINING = 'px-0.5 text-right whitespace-nowrap tabular-nums'

export type LimitsMode = 'compact' | 'page'

function compactSummary(limits: EngineLimits[]): string {
  return limits
    .map(entry => {
      const fiveHour = entry.limits.find(item => item.name === '5h')
      return `${engineName(entry.engine).slice(0, 3)} ${remainingText(fiveHour)}`
    })
    .join(' · ')
}

export function LimitsPanel({
  limits,
  offline,
  mode = 'page',
  open = true,
  onToggle,
}: {
  limits: EngineLimits[]
  offline: boolean
  mode?: LimitsMode
  open?: boolean
  onToggle?: () => void
}) {
  const [refreshing, setRefreshing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pageErrors, setPageErrors] = useState<Record<string, string>>({})
  const [pageBusy, setPageBusy] = useState(false)
  const refreshPage = async (includeClaude: boolean) => {
    setPageBusy(true)
    setPageErrors({})
    for (const entry of limits.filter(item => includeClaude || item.engine !== 'claude')) {
      try {
        await api.refreshLimits(entry.engine)
      } catch (failure) {
        setPageErrors(previous => ({ ...previous, [entry.engine]: errorMessage(failure) }))
      }
    }
    setPageBusy(false)
  }
  const refresh = async (entry: EngineLimits) => {
    setRefreshing(entry.engine)
    setError(null)
    try {
      await api.refreshLimits(entry.engine)
    } catch (failure) {
      setError(engineError(entry.engine, errorMessage(failure)))
    } finally {
      setRefreshing(null)
    }
  }

  if (mode === 'page') {
    return (
      <LimitsPage
        limits={limits.map(entry => ({ ...entry, error: pageErrors[entry.engine] ?? entry.error }))}
        offline={offline}
        error={error}
        refreshing={pageBusy ? 'all' : null}
        onRefresh={includeClaude => void refreshPage(includeClaude)}
      />
    )
  }

  return (
    <section className="text-xs" aria-label="Engine limits" data-mode="compact">
      {onToggle ? (
        <Button variant="ghost" className="w-full px-1.5 py-1" aria-expanded={open} onClick={onToggle}>
          <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />
          <SectionTitle as="span">Limits</SectionTitle>
          {!open && (
            <Text size="2xs" tone="faint" className="ml-auto truncate tabular-nums">
              {compactSummary(limits)}
            </Text>
          )}
        </Button>
      ) : (
        <SectionTitle className="px-1.5 pb-1.5">Limits</SectionTitle>
      )}
      {open && (
        <>
          {error && (
            <Text as="div" size="xs" tone="destructive" className="px-1 pb-1 whitespace-pre-wrap" role="alert">
              {error}
            </Text>
          )}
          <CompactTable limits={limits} offline={offline} refreshing={refreshing} onRefresh={entry => void refresh(entry)} />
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

function CompactTable({
  limits,
  offline,
  refreshing,
  onRefresh,
}: {
  limits: EngineLimits[]
  offline: boolean
  refreshing: string | null
  onRefresh: (entry: EngineLimits) => void
}) {
  return (
    <table className="w-full table-fixed border-collapse" aria-label="Engine limits">
      <colgroup>
        <col />
        <col className="w-18" />
        <col className="w-10" />
        <col className="w-10" />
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
              <th scope="row" className={cn(CELL, 'overflow-hidden pr-0')}>
                <div className="flex min-w-0 items-center gap-1 text-2xs">
                  <EngineIcon engine={entry.engine} className="size-3" />
                  <Text
                    size="2xs"
                    tone={entry.error ? 'destructive' : 'default'}
                    className="min-w-0 truncate"
                    title={entry.error ?? name}
                    aria-description={entry.error ?? undefined}
                  >
                    {name}
                  </Text>
                </div>
              </th>
              <td className={cn(CELL, 'overflow-hidden')}>
                <div className="grid justify-items-start gap-px text-2xs leading-tight">
                  <time
                    className="max-w-full truncate whitespace-nowrap tabular-nums"
                    dateTime={entry.checkedAt ?? undefined}
                    title={entry.checkedAt ? clockTime(entry.checkedAt) : 'never'}
                  >
                    {entry.checkedAt ? shortClockTime(entry.checkedAt) : 'never'}
                  </time>
                  <Button
                    variant="text"
                    size="inline"
                    className="text-2xs leading-tight"
                    disabled={offline || entry.busy || refreshing !== null}
                    onClick={() => onRefresh(entry)}
                    aria-label={`Recheck ${name} limits`}
                    title={entry.engine === 'claude' ? 'Uses one small Haiku turn' : `Recheck ${name} limits`}
                  >
                    {entry.busy || refreshing === entry.engine ? 'Checking…' : 'Recheck'}
                  </Button>
                </div>
              </td>
              {['5h', 'week'].map(limitName => {
                const limit = entry.limits.find(item => item.name === limitName)
                const label = shortLimitLabel(limitName)
                return (
                  <td
                    className={cn(CELL, REMAINING, 'text-2xs')}
                    key={limitName}
                    aria-label={`${label} limit remaining`}
                    title={observation(limit)}
                  >
                    <Text size="2xs" tone={quotaTone(limit, offline)} className="tabular-nums">
                      {remainingText(limit)}
                    </Text>
                  </td>
                )
              })}
            </tr>
            {entry.error && (
              <tr>
                <td colSpan={4} className="px-1 pt-0 pb-1.5 text-2xs text-destructive wrap-anywhere">
                  {engineError(entry.engine, entry.error)}
                </td>
              </tr>
            )}
            {extraLimits.length > 0 && (
              <tr>
                <td colSpan={4} className={cn(CELL, 'text-2xs wrap-anywhere [&>span+span]:ml-2')}>
                  {extraLimits.map(limit => (
                    <Text key={limit.name} size="2xs" tone={quotaTone(limit, offline)} title={observation(limit)} className="tabular-nums">
                      {limit.name}: {remainingText(limit)} left
                    </Text>
                  ))}
                </td>
              </tr>
            )}
          </tbody>
        )
      })}
    </table>
  )
}
