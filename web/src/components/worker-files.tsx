import type { Worker } from '@contracts/api'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { WorkerChanges } from '@/components/worker-changes'
import { branchParts, folderName } from '@/lib/format'

function BranchLabel({ branch }: { branch: string }) {
  const { head, tail } = branchParts(branch)
  return (
    <Text size="xs" tone="muted" mono className="flex min-w-0" title={branch}>
      {head && <span className="min-w-0 truncate">{head}</span>}
      <span className="shrink-0">{tail}</span>
    </Text>
  )
}

export function WorkerFiles({ worker, offline }: { worker: Worker; offline: boolean }) {
  if (!worker.repo) {
    return (
      <>
        <Text size="xs" tone="muted" mono className="min-w-0 truncate" title={worker.folder}>
          {folderName(worker.folder)}
        </Text>
        <EmptyState description="This folder is not a git repository, so file changes are not tracked." />
      </>
    )
  }
  return (
    <>
      <BranchLabel branch={worker.repo.branch} />
      <WorkerChanges worker={worker} offline={offline} />
    </>
  )
}
