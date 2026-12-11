import { Bot, GitBranch, ListChecks, Slash, X } from 'lucide-react'

import type { Mention, MentionKind } from '@contracts/mentions'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import type { MenuEntry } from '@/lib/composer-menu'
import { cn } from '@/lib/utils'

const KIND_ICON = { task: ListChecks, repo: GitBranch, engine: Bot, skill: Slash } satisfies Record<MentionKind, typeof Bot>

export function MentionChip({ mention, onRemove, disabled }: { mention: Mention; onRemove?: () => void; disabled?: boolean }) {
  const Icon = KIND_ICON[mention.kind]
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 rounded-md border bg-popover px-1.5 py-0.5 text-xs text-foreground"
      data-testid="mention-chip"
      title={`${mention.kind} ${mention.id}`}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="truncate">{mention.label}</span>
      {onRemove && (
        <Button
          variant="ghost"
          size="icon"
          className="[&_svg]:size-3.5"
          aria-label={`Remove ${mention.label}`}
          disabled={disabled}
          onClick={onRemove}
        >
          <X />
        </Button>
      )}
    </span>
  )
}

function entryText(entry: MenuEntry): { key: string; label: string; detail: string } {
  if (entry.type === 'skill') return { key: `skill:${entry.name}`, label: `/${entry.name}`, detail: entry.description }
  const { kind, id, label } = entry.mention
  return { key: `${kind}:${id}`, label, detail: kind === 'repo' ? id : kind }
}

export function ComposerMenuPopup({
  entries,
  active,
  onPick,
  onHover,
}: {
  entries: MenuEntry[]
  active: number
  onPick: (entry: MenuEntry) => void
  onHover: (index: number) => void
}) {
  return (
    <div
      role="listbox"
      aria-label="Suggestions"
      className="absolute inset-x-0 bottom-full z-10 mb-1.5 overflow-hidden rounded-xl border bg-popover p-1 shadow-md"
      data-testid="composer-menu"
    >
      {entries.map((entry, index) => {
        const { key, label, detail } = entryText(entry)
        return (
          <Button
            key={key}
            role="option"
            aria-selected={index === active}
            variant="ghost"
            size="row"
            className={cn('w-full min-w-0', index === active && 'bg-accent')}
            onMouseDown={event => event.preventDefault()}
            onMouseMove={() => onHover(index)}
            onClick={() => onPick(entry)}
          >
            <Text className="shrink-0">{label}</Text>
            <Text size="xs" tone="faint" className="min-w-0 truncate">
              {detail}
            </Text>
          </Button>
        )
      })}
    </div>
  )
}
