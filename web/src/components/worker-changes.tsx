import { ChevronRight, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import type { FileChange, Worker } from '@contracts/api'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { patchFiles } from '@/lib/diff'
import type { PatchFile } from '@/lib/diff'
import { clockTime } from '@/lib/format'
import { meta } from '@/lib/styles'
import { cn } from '@/lib/utils'

const CHANGES_REFRESH_MS = 15_000

const PATCH_TONE = { add: 'added', del: 'removed', hunk: 'faint', context: 'default' } as const
const PATCH_BG = { add: 'bg-added/10', del: 'bg-removed/10', hunk: 'bg-card', context: '' } as const

const FILE_STATUS: Record<FileChange['status'], string> = {
  added: 'new',
  modified: '',
  deleted: 'deleted',
  renamed: 'renamed',
  copied: 'copied',
  'type-changed': 'type changed',
  unmerged: 'unmerged',
  unknown: '',
}

function splitPath(path: string): { dir: string; name: string } {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  if (slash === -1) return { dir: '', name: path }
  return { dir: path.slice(0, slash + 1), name: path.slice(slash + 1) }
}

function anchorId(path: string): string {
  return `diff-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

export function WorkerChanges({ worker, offline }: { worker: Worker; offline: boolean }) {
  const running = worker.status === 'in_progress'
  const { data, error, loading, reload } = useFetched(
    signal => api.changes(worker.id, signal),
    [worker.id, worker.status],
    running ? CHANGES_REFRESH_MS : null,
  )
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  if (!data && !error) {
    return (
      <Text as="div" tone="faint">
        Loading changes…
      </Text>
    )
  }

  const diff = data?.diff
  const blocks = diff?.patch ? patchFiles(diff.patch) : []
  const blockPaths = new Set(blocks.map(block => block.path))

  const jumpToFile = (path: string) => {
    setCollapsed(current => ({ ...current, [path]: false }))
    requestAnimationFrame(() => {
      document.getElementById(anchorId(path))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  return (
    <>
      <div className={meta}>
        {data && <span>Checked {clockTime(data.fetchedAt)}</span>}
        <Button variant="outline" size="sm" disabled={offline || loading} onClick={reload}>
          <RefreshCw className={cn('size-3', loading && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
        {running && <span>Refreshes every 15 seconds while the worker runs</span>}
      </div>
      {error && (
        <Text as="div" tone="destructive" className="whitespace-pre-wrap" role="alert">
          {error}
        </Text>
      )}
      {data && !diff && <EmptyState description="File changes are unavailable for this worker." />}
      {diff && (
        <>
          {diff.files.length ? (
            <div className="flex flex-col gap-0.5 font-mono text-xs">
              {diff.files.map(file => (
                <FileSummary key={file.path} file={file} onSelect={blockPaths.has(file.path) ? () => jumpToFile(file.path) : undefined} />
              ))}
            </div>
          ) : (
            <EmptyState description="No file changes since this worker started." />
          )}
          {blocks.length > 0 && (
            <div className="flex flex-col gap-3">
              {blocks.map((block, index) => (
                <DiffBlock
                  key={`${block.path}-${index}`}
                  block={block}
                  open={!collapsed[block.path]}
                  onToggle={() => setCollapsed(current => ({ ...current, [block.path]: !current[block.path] }))}
                />
              ))}
            </div>
          )}
          {diff.truncated && (
            <Text as="div" size="xs" tone="faint">
              Some changes are hidden because the diff is too long.
            </Text>
          )}
        </>
      )}
    </>
  )
}

function FileSummary({ file, onSelect }: { file: FileChange; onSelect?: () => void }) {
  const { dir, name } = splitPath(file.path)
  const content = (
    <>
      <span className="flex min-w-0 flex-1 items-baseline" title={file.path}>
        {dir && <span className="min-w-0 truncate text-faint">{dir}</span>}
        <span className="shrink-0 font-medium text-foreground">{name}</span>
      </span>
      {FILE_STATUS[file.status] && (
        <Text size="xs" tone="faint" mono>
          {FILE_STATUS[file.status]}
        </Text>
      )}
      {file.skipped && (
        <Text size="xs" tone="faint" mono>
          Skipped ({file.skipped})
        </Text>
      )}
      {file.binary && (
        <Text size="xs" tone="faint" mono>
          Binary
        </Text>
      )}
      {file.added !== null && (
        <Text size="xs" tone="added" mono className="tabular-nums">
          +{file.added}
        </Text>
      )}
      {file.removed !== null && (
        <Text size="xs" tone="removed" mono className="tabular-nums">
          −{file.removed}
        </Text>
      )}
    </>
  )
  if (onSelect) {
    return (
      <Button variant="row" size="xs" className="w-full gap-2 px-1.5 py-1 font-mono" onClick={onSelect}>
        {content}
      </Button>
    )
  }
  return <div className="flex flex-wrap items-center gap-x-2 px-1.5 py-1">{content}</div>
}

function DiffBlock({ block, open, onToggle }: { block: PatchFile; open: boolean; onToggle: () => void }) {
  const { dir, name } = splitPath(block.path || 'Patch')
  return (
    <div id={block.path ? anchorId(block.path) : undefined} className="overflow-hidden rounded-md border bg-background">
      <Button
        variant="ghost"
        size="xs"
        className="w-full rounded-none border-b bg-card px-2 py-1.5 font-mono"
        aria-expanded={open}
        onClick={onToggle}
      >
        <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />
        <span className="flex min-w-0 flex-1 items-baseline" title={block.path}>
          {dir && <span className="min-w-0 truncate text-faint">{dir}</span>}
          <span className="shrink-0 font-medium text-foreground">{name}</span>
        </span>
      </Button>
      {open && (
        <div className="overflow-x-auto py-1.5 font-mono text-xs leading-relaxed whitespace-pre">
          {block.lines.map((line, index) => (
            <Text as="div" key={index} size="xs" mono tone={PATCH_TONE[line.kind]} className={cn('px-2.5', PATCH_BG[line.kind])}>
              {line.text || ' '}
            </Text>
          ))}
        </div>
      )}
    </div>
  )
}
