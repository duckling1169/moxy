import type { ModelChoice, ModelOption } from '@contracts/api'

export function formatEffort(effort: string): string {
  return effort.slice(0, 1).toUpperCase() + effort.slice(1)
}

export function formatModelLabel(
  { model, effort }: Pick<ModelChoice, 'model' | 'effort'>,
  models: ModelOption[],
  fallback: string,
): string {
  const label = models.find(option => (model === null ? option.isDefault : option.id === model))?.label ?? model ?? fallback
  return effort ? `${label} ${formatEffort(effort)}` : label
}
