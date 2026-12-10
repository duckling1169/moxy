import type { Worker } from '../contracts/api.js'
import type { Worktrees } from '../repos/worktrees.js'
import { errorText } from '../shared/errors.js'
import type { TurnEnding } from './store.js'

export async function trackDelivery(worktrees: Worktrees, worker: { cwd: string; repo: NonNullable<Worker['repo']> }) {
  const warnings: string[] = []
  const mainStatus = () =>
    worktrees.statusSnapshot(worker.repo.root).catch((error: unknown) => {
      warnings.push(`Could not check the main checkout: ${errorText(error)}`)
      return null
    })
  const before = await mainStatus()
  await worktrees.verify(worker)
  return async (ending: TurnEnding): Promise<void> => {
    const diagnostics = ending.diagnostics ?? { stopReason: null, toolStepCount: 0, toolSteps: [], warnings: [] }
    try {
      await worktrees.verify(worker)
      diagnostics.delivery = await worktrees.delivery(worker.cwd, worker.repo.baseCommit)
      if (!diagnostics.delivery.commitsAhead && !diagnostics.delivery.uncommittedFiles.length) warnings.push('no changes in worktree')
    } catch (error) {
      warnings.push(`Could not check worktree delivery: ${errorText(error)}`)
    }
    const after = before && (await mainStatus())
    if (before && after) {
      const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort()
      if (changed.length) warnings.push(`Uncommitted changes in the main checkout during this turn: ${changed.join(', ')}`)
    }
    ending.diagnostics = { ...diagnostics, warnings: [...diagnostics.warnings, ...warnings] }
    ending.deliveryWarnings = warnings
  }
}
