import type { ModelChoice } from '@contracts/api'
import { engineName } from '@/components/engine-icon'
import { useModelCatalog } from '@/hooks/use-model-catalog'
import { clockTime } from '@/lib/format'
import { formatModelLabel } from '@/lib/model-label'

export function ModelLabel({ choice, at }: { choice: ModelChoice; at?: string }) {
  const { data } = useModelCatalog(choice.engine)
  return (
    <span>
      {formatModelLabel(choice, data?.models ?? [], engineName(choice.engine))}
      {at && (
        <>
          {' '}
          <span className="whitespace-nowrap">
            · <time dateTime={at}>{clockTime(at)}</time>
          </span>
        </>
      )}
    </span>
  )
}
