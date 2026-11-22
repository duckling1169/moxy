import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import type { ModelChoice } from '@contracts/api'
import { ORCHESTRATOR_ENGINES } from '@contracts/engines'
import { EngineIcon, engineName } from '@/components/engine-icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Text } from '@/components/ui/text'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'

type Choice = { value: string | null; label: string }

function formatEffort(effort: string): string {
  return effort.slice(0, 1).toUpperCase() + effort.slice(1)
}

export function ComposerControls({
  orchestrator,
  offline,
  preview,
  onConfigure,
}: {
  orchestrator: ModelChoice
  offline: boolean
  preview: boolean
  onConfigure: (choice: ModelChoice) => void
}) {
  const catalog = useFetched(
    signal => (offline ? Promise.resolve(null) : api.models(orchestrator.engine, signal)),
    [orchestrator.engine, offline, preview],
  )
  const models = catalog.data?.engine === orchestrator.engine ? catalog.data.models : []
  const selectedModel =
    models.find(model => model.id === orchestrator.model) ??
    (orchestrator.model === null ? models.find(model => model.isDefault) : undefined)
  const modelLabel = selectedModel?.label ?? orchestrator.model ?? 'Default model'
  const effortLabel = orchestrator.effort ? formatEffort(orchestrator.effort) : 'Default effort'

  return (
    <>
      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1 text-xs">
        {preview && (
          <Text size="xs" tone="muted" className="mr-auto">
            Scripted preview
          </Text>
        )}
        <Picker
          label="Next-turn orchestrator"
          trigger={<EngineIcon engine={orchestrator.engine} className="size-3.5" />}
          triggerLabel={`Orchestrator: ${engineName(orchestrator.engine)}`}
          choices={ORCHESTRATOR_ENGINES.map(engine => ({ value: engine, label: engineName(engine) }))}
          value={orchestrator.engine}
          disabled={offline}
          icon={value => value && <EngineIcon engine={value} className="size-3.5" />}
          onChange={engine => {
            if (engine) onConfigure({ engine: engine as ModelChoice['engine'], model: null, effort: null })
          }}
        />
        <Picker
          label="Next-turn model"
          trigger={<span className="max-w-40 truncate">{modelLabel}</span>}
          triggerLabel={`Next-turn model: ${modelLabel}`}
          choices={withCurrent(
            [{ value: null, label: 'Default' }, ...models.map(model => ({ value: model.id, label: model.label }))],
            orchestrator.model,
          )}
          value={orchestrator.model}
          disabled={offline}
          onChange={model => onConfigure({ engine: orchestrator.engine, model, effort: null })}
        />
        <Picker
          label="Next-turn effort"
          trigger={effortLabel}
          triggerLabel={`Next-turn effort: ${orchestrator.effort ? formatEffort(orchestrator.effort) : 'Default'}`}
          choices={withCurrent(
            [
              { value: null, label: 'Default' },
              ...(selectedModel?.efforts ?? []).map(effort => ({ value: effort, label: formatEffort(effort) })),
            ],
            orchestrator.effort,
            formatEffort,
          )}
          value={orchestrator.effort}
          disabled={offline}
          onChange={effort => onConfigure({ engine: orchestrator.engine, model: orchestrator.model, effort })}
        />
      </div>
      {(catalog.error || catalog.data?.error) && (
        <Text as="div" size="xs" tone="destructive">
          Model list: {catalog.error ?? catalog.data?.error}{' '}
          <Button variant="link" size="inline" disabled={offline} onClick={catalog.reload}>
            Retry
          </Button>
        </Text>
      )}
    </>
  )
}

function withCurrent(choices: Choice[], current: string | null, format: (value: string) => string = value => value): Choice[] {
  return current === null || choices.some(choice => choice.value === current)
    ? choices
    : [...choices, { value: current, label: format(current) }]
}

type PickerProps = {
  label: string
  trigger: ReactNode
  triggerLabel: string
  choices: Choice[]
  value: string | null
  disabled: boolean
  icon?: (value: string | null) => ReactNode
  onChange: (value: string | null) => void
}

function Picker({ label, trigger, triggerLabel, choices, value, disabled, icon, onChange }: PickerProps) {
  const key = (item: string | null) => item ?? ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground max-md:min-h-9 max-md:px-2"
          aria-label={triggerLabel}
          title={label}
        >
          {trigger}
          <ChevronDown className="size-3 shrink-0 opacity-60" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-52">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={key(value)}
          onValueChange={next => {
            const choice = choices.find(item => key(item.value) === next)
            if (choice && choice.value !== value) onChange(choice.value)
          }}
        >
          {choices.map(choice => (
            <DropdownMenuRadioItem key={key(choice.value)} value={key(choice.value)} className="gap-2 max-md:py-2.5">
              {icon && <span aria-hidden="true">{icon(choice.value)}</span>}
              {choice.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
