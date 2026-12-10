import type { EngineLimits } from '@contracts/api'
import { Text } from '@/components/ui/text'
import { engineError } from '@/lib/engine-error'

export function UsageError({ entry, alert = false }: { entry: EngineLimits; alert?: boolean }) {
  if (!entry.error) return null
  if (!entry.temporary)
    return (
      <Text as="div" size="xs" tone="destructive" className="whitespace-pre-wrap" {...(alert ? { role: 'alert' } : {})}>
        {engineError(entry.engine, entry.error)}
      </Text>
    )
  return (
    <details className="text-2xs text-muted-foreground wrap-anywhere">
      <summary className="w-fit cursor-pointer rounded-md">
        Usage temporarily unavailable{entry.limits.length > 0 && ' · Stale readings'}
      </summary>
      <Text as="p" size="2xs" tone="muted" className="py-1">
        {entry.error}
      </Text>
    </details>
  )
}
