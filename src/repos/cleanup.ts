import { lstat, readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

import { errorText, lastLine } from '../shared/errors.js'
import type { Exec } from '../shared/exec.js'
import { registeredCheckout } from './checkout.js'
import type { Checkout } from './checkout.js'
import { git, gitOk } from './git.js'
import { recordedMerge, WORKER_BRANCH_PREFIX } from './merged-ref.js'

type CleanupTarget = { root: string; base: string; branch: string; worktree?: string }

export async function mergedBranches(run: Exec, root: string, base: string): Promise<string[]> {
  const branches = await gitOk(run, root, ['branch', '--merged', `refs/heads/${base}`, '--format=%(refname)', 'moxy/*'])
  const prefix = 'refs/heads/'
  return branches
    .split(/\r?\n/)
    .filter(ref => ref.startsWith(prefix + WORKER_BRANCH_PREFIX))
    .map(ref => ref.slice(prefix.length))
}

async function verifyTip(run: Exec, { root, base, branch }: CleanupTarget, revision: string): Promise<void> {
  const [tip, secondParent] = await Promise.all([
    gitOk(run, root, ['rev-parse', '--verify', `refs/heads/${branch}`]),
    gitOk(run, root, ['rev-parse', '--verify', `${revision}^2`]),
  ])
  if (tip !== secondParent) throw new Error('branch tip differs from the verified merge')
  const ancestor = await git(run, root, ['merge-base', '--is-ancestor', tip, `refs/heads/${base}`])
  if (ancestor.code === 1) throw new Error(`branch is unmerged into ${base}`)
  if (ancestor.code !== 0) throw new Error(lastLine(ancestor.stderr) || `git exited with ${ancestor.code}`)
}

const REBUILDABLE_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'test-results', '.godot'])

// Ignored build output (`!! path` in porcelain status) can be recreated, so it doesn't block removal.
// Only a whole ignored directory (git prints it as `dir/`) with a build-output name counts, at any depth.
// Any other entry, including ignored files inside such a folder name, still blocks.
function isRebuildableOutput(entry: string): boolean {
  if (!entry.startsWith('!! ') || !entry.endsWith('/')) return false
  const name = entry.slice(3, -1).split('/').pop() ?? ''
  return REBUILDABLE_DIRS.has(name) || name.endsWith('-dist')
}

async function checkClean(run: Exec, checkout: Checkout): Promise<void> {
  if (checkout.locked) throw new Error(`worktree is locked: ${checkout.path}`)
  const status = await gitOk(run, checkout.path, [
    '--no-optional-locks',
    'status',
    '--porcelain',
    '-z',
    '--untracked-files=normal',
    '--ignored',
    '--ignore-submodules=none',
  ])
  const blocking = status.split('\0').filter(entry => entry && !isRebuildableOutput(entry))
  if (blocking.length) throw new Error(`worktree has changes or untracked files: ${checkout.path}`)
}

async function pruneMetadata(run: Exec, root: string): Promise<string> {
  const preview = await git(run, root, ['worktree', 'prune', '--dry-run', '--verbose'])
  if (preview.code !== 0) throw new Error(lastLine(preview.stderr) || `git exited with ${preview.code}`)
  if (preview.stdout || preview.stderr) return ' (left unrelated stale worktree registrations in place)'
  await gitOk(run, root, ['worktree', 'prune'])
  return ''
}

async function checkWindowsDeleteAccess(path: string): Promise<void> {
  await rename(path, path)
  if (!(await lstat(path)).isDirectory()) return
  for (const entry of await readdir(path)) await checkWindowsDeleteAccess(join(path, entry))
}

async function removeCheckout(run: Exec, root: string, path: string): Promise<void> {
  if (process.platform === 'win32') {
    await checkWindowsDeleteAccess(path)
    await checkWindowsDeleteAccess(await gitOk(run, path, ['rev-parse', '--absolute-git-dir']))
  }
  await gitOk(run, root, ['-c', 'status.showUntrackedFiles=all', 'worktree', 'remove', '--', path])
}

export async function cleanMergedBranch(run: Exec, target: CleanupTarget, apply: boolean): Promise<string> {
  const { root, branch } = target
  let description = branch
  let removedCheckout: string | undefined
  try {
    const checkout = await registeredCheckout(run, target)
    if (checkout) description += ` and worktree ${checkout.path}`
    const revision = await recordedMerge(run, root, branch)
    if (!revision) throw new Error('no durable diff from a verified merge')
    await verifyTip(run, target, revision)
    if (checkout) await checkClean(run, checkout)
    if (!apply) return `Would remove ${description}`
    if (checkout) {
      await removeCheckout(run, root, checkout.path)
      removedCheckout = checkout.path
    }
    await verifyTip(run, target, revision)
    await gitOk(run, root, ['branch', '-d', '--', branch])
    const metadata = await pruneMetadata(run, root).catch((error: unknown) => ` (worktree prune failed: ${errorText(error)})`)
    return `Removed ${description}${metadata}`
  } catch (error) {
    if (removedCheckout) return `Removed worktree ${removedCheckout}. Kept ${branch}: ${errorText(error)}`
    return `Skipped ${description}: ${errorText(error)}`
  }
}
