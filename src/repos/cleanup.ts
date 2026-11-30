import { lstat, readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

import { errorText, lastLine } from '../shared/errors.js'
import type { Exec } from '../shared/exec.js'
import { samePath } from './folders.js'
import { git, gitOk } from './git.js'
import { gitPaths } from './git-parse.js'
import { recordedMerge, WORKER_BRANCH_PREFIX } from './merged-ref.js'

type Checkout = { path: string; branch: string | undefined; locked: boolean }
type CleanupTarget = { root: string; base: string; branch: string; worktree?: string }

export async function mergedBranches(run: Exec, root: string, base: string): Promise<string[]> {
  const branches = await gitOk(run, root, ['branch', '--merged', `refs/heads/${base}`, '--format=%(refname)', 'moxy/*'])
  const prefix = 'refs/heads/'
  return branches
    .split(/\r?\n/)
    .filter(ref => ref.startsWith(prefix + WORKER_BRANCH_PREFIX))
    .map(ref => ref.slice(prefix.length))
}

async function checkouts(run: Exec, root: string): Promise<Checkout[]> {
  const output = await gitOk(run, root, ['worktree', 'list', '--porcelain', '-z'])
  return output
    .split('\0\0')
    .filter(Boolean)
    .map(checkout => {
      const [path = '', ...fields] = gitPaths(checkout)
      return {
        path: path.slice('worktree '.length),
        branch: fields.find(field => field.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length),
        locked: fields.some(field => field === 'locked' || field.startsWith('locked ')),
      }
    })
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

async function registeredCheckout(run: Exec, target: CleanupTarget): Promise<Checkout | undefined> {
  const [main, ...linked] = await checkouts(run, target.root)
  if (!main || !samePath(main.path, target.root)) throw new Error('repository path is not the main checkout')
  if (main.branch === target.branch) throw new Error('branch is in the main checkout')
  const matches = linked.filter(checkout => checkout.branch === target.branch)
  const checkout = matches[0]
  if (matches.length > 1) throw new Error('branch is checked out in multiple worktrees')
  if (target.worktree && (!checkout || !samePath(checkout.path, target.worktree))) {
    throw new Error('worker path no longer matches the Git worktree')
  }
  return checkout
}

async function checkClean(run: Exec, checkout: Checkout): Promise<void> {
  if (checkout.locked) throw new Error(`worktree is locked: ${checkout.path}`)
  const status = await gitOk(run, checkout.path, [
    '--no-optional-locks',
    'status',
    '--porcelain',
    '-z',
    '--untracked-files=all',
    '--ignored',
    '--ignore-submodules=none',
  ])
  if (status) throw new Error(`worktree has changes or untracked files: ${checkout.path}`)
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
