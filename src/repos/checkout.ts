import { lstat, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import type { Exec } from '../shared/exec.js'
import { errorText } from '../shared/errors.js'
import { samePath } from './folders.js'
import { gitOk } from './git.js'
import { gitPaths } from './git-parse.js'

export const WORKTREE_IDENTITY_ERROR = 'could not verify worker checkout: '

type CheckoutTarget = { root: string; branch: string; worktree?: string }
export type Checkout = { path: string; branch: string | undefined; locked: boolean }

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

export async function registeredCheckout(run: Exec, target: CheckoutTarget): Promise<Checkout | undefined> {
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

export async function verifyCheckout(run: Exec, expected: { worktree: string; repoRoot: string; branch: string }): Promise<void> {
  const { worktree, branch, repoRoot } = expected
  try {
    await registeredCheckout(run, { root: repoRoot, branch, worktree })
    const output = await gitOk(run, worktree, [
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--git-common-dir',
      '--symbolic-full-name',
      'HEAD',
    ])
    const [top, common, ref] = output.split(/\r?\n/)
    if (
      !top ||
      !common ||
      !samePath(await realpath(top), worktree) ||
      !samePath(await realpath(common), join(repoRoot, '.git')) ||
      samePath(worktree, repoRoot)
    )
      throw new Error(`expected a linked worktree of ${repoRoot} at ${worktree}`)
    if (ref !== `refs/heads/${branch}`) throw new Error(`expected ${branch} in ${worktree}, found ${ref ?? 'no branch'}`)
  } catch (error) {
    throw new Error(`${WORKTREE_IDENTITY_ERROR}${worktree} (${branch}): ${errorText(error)}`, { cause: error })
  }
}

export function commitsAhead(run: Exec, cwd: string, baseCommit: string): Promise<number> {
  return gitOk(run, cwd, ['rev-list', '--count', `${baseCommit}..HEAD`]).then(Number)
}

export async function checkoutStatus(run: Exec, cwd: string): Promise<Map<string, string>> {
  const output = await gitOk(run, cwd, ['--no-optional-locks', 'status', '--porcelain=v2', '-z', '--no-renames', '--untracked-files=all'])
  const snapshot = new Map<string, string>()
  for (const entry of gitPaths(output)) {
    const fields = STATUS_FIELDS[entry.charAt(0)]
    if (fields === undefined) throw new Error('unexpected Git status entry')
    const path = entry.split(' ').slice(fields).join(' ')
    const stat = await lstat(join(cwd, path), { bigint: true }).catch((error: unknown) => {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
      return null
    })
    snapshot.set(path, stat ? `${entry}\0${String(stat.mtimeNs)}\0${String(stat.size)}` : entry)
  }
  return snapshot
}

const STATUS_FIELDS: Record<string, number> = { '?': 1, u: 10, '1': 8 }
