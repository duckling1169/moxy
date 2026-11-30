import type { Exec } from '../shared/exec.js'
import { git, gitOk } from './git.js'

export const WORKER_BRANCH_PREFIX = 'moxy/'

function mergeRef(branch: string): string {
  if (!branch.startsWith(WORKER_BRANCH_PREFIX)) throw new Error(`not a Moxy branch: ${branch}`)
  return `refs/moxy/merged/${branch.slice(WORKER_BRANCH_PREFIX.length)}`
}

export async function recordedMerge(run: Exec, root: string, branch: string): Promise<string | null> {
  if (!branch.startsWith(WORKER_BRANCH_PREFIX)) return null
  const result = await git(run, root, ['rev-parse', '--quiet', '--verify', mergeRef(branch)])
  if (result.code === 1) return null
  if (result.code !== 0) throw new Error(`could not read merge ref for ${branch}: ${result.stderr.trim()}`)
  return result.stdout
}

export async function recordMerge(run: Exec, root: string, merge: { branch: string; revision: string }): Promise<void> {
  await gitOk(run, root, ['update-ref', mergeRef(merge.branch), merge.revision, '0'.repeat(merge.revision.length)])
}
