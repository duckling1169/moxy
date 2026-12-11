import { access, mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, it } from 'vitest'

import { exec } from '../shared/exec.js'
import type { Exec } from '../shared/exec.js'
import { temporaryRepo } from '../testing/harness.js'
import { cleanMergedBranch } from './cleanup.js'
import { gitOk } from './git.js'
import { Merger } from './merge.js'
import { pruneRepo } from './prune.js'

async function checkout() {
  const root = await temporaryRepo()
  const worktree = join(root, '..', 'worker checkout')
  const branch = 'moxy/worker'
  const git = (...args: string[]) => gitOk(exec, root, args)
  await git('worktree', 'add', '-b', branch, worktree)
  await writeFile(join(worktree, 'worker.txt'), 'worker content\n')
  const request = { repoRoot: root, base: 'main', baseCommit: await git('rev-parse', 'HEAD'), branch, worktree, title: 'Worker edit' }
  return { git, request, target: { root, base: 'main', branch, worktree } }
}

async function mergedCheckout() {
  const setup = await checkout()
  expect(await new Merger().merge(setup.request)).toMatchObject({ verified: true })
  return setup
}

it('previews verified cleanup by default and applies it when asked', async () => {
  const { git, target } = await mergedCheckout()
  await git('branch', 'personal')
  expect(await pruneRepo(exec, target.root, false)).toEqual([expect.stringMatching(/^Would remove moxy\/worker and worktree /)])
  await expect(access(target.worktree)).resolves.toBeUndefined()
  expect(await pruneRepo(exec, target.root, true)).toEqual([expect.stringMatching(/^Removed moxy\/worker and worktree /)])
  await expect(access(target.worktree)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await git('branch', '--list', '--format=%(refname:short)')).toBe('main\npersonal')
})

it.each([
  ['dirty', 'worker.txt', 'has changes or untracked files'],
  ['untracked', 'new.txt', 'has changes or untracked files'],
  ['locked', null, 'is locked'],
])('retains a %s verified checkout and its branch', async (_state, file, reason) => {
  const { git, target } = await mergedCheckout()
  if (file) await writeFile(join(target.worktree, file), 'after the merge\n')
  else await git('worktree', 'lock', '--reason', 'in use', target.worktree)
  expect(await pruneRepo(exec, target.root, true)).toEqual([expect.stringContaining(reason)])
  await expect(access(target.worktree)).resolves.toBeUndefined()
  expect(await git('branch', '--list', target.branch)).toContain(target.branch)
})

it('removes a checkout whose only extra files are ignored build output', async () => {
  const { git, target } = await mergedCheckout()
  const common = await git('rev-parse', '--path-format=absolute', '--git-common-dir')
  await writeFile(join(common, 'info', 'exclude'), 'node_modules/\nweb-dist/\n')
  await mkdir(join(target.worktree, 'node_modules', 'pkg'), { recursive: true })
  await writeFile(join(target.worktree, 'node_modules', 'pkg', 'index.js'), 'built\n')
  await mkdir(join(target.worktree, 'web-dist'))
  await writeFile(join(target.worktree, 'web-dist', 'app.js'), 'built\n')
  expect(await pruneRepo(exec, target.root, true)).toEqual([expect.stringMatching(/^Removed moxy\/worker and worktree /)])
  await expect(access(target.worktree)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('retains a checkout with other ignored files', async () => {
  const { git, target } = await mergedCheckout()
  const common = await git('rev-parse', '--path-format=absolute', '--git-common-dir')
  await writeFile(join(common, 'info', 'exclude'), 'node_modules/\n*.png\n')
  await mkdir(join(target.worktree, 'node_modules'))
  await writeFile(join(target.worktree, 'node_modules', 'index.js'), 'built\n')
  await writeFile(join(target.worktree, 'map.png'), 'output\n')
  expect(await pruneRepo(exec, target.root, true)).toEqual([expect.stringContaining('has changes or untracked files')])
  await expect(access(target.worktree)).resolves.toBeUndefined()
  expect(await git('branch', '--list', target.branch)).toContain(target.branch)
})

it('retains a checkout with an ignored file under a build-named folder', async () => {
  const { git, target } = await mergedCheckout()
  const common = await git('rev-parse', '--path-format=absolute', '--git-common-dir')
  await writeFile(join(common, 'info', 'exclude'), 'local.json\n')
  await mkdir(join(target.worktree, 'config', 'build'), { recursive: true })
  await writeFile(join(target.worktree, 'config', 'build', 'local.json'), '{}\n')
  expect(await pruneRepo(exec, target.root, true)).toEqual([expect.stringContaining('has changes or untracked files')])
  await expect(access(target.worktree)).resolves.toBeUndefined()
})

it('keeps the branch if Git cannot remove the checkout', async () => {
  const { git, target } = await mergedCheckout()
  const run: Exec = (command, args, options) =>
    args.includes('remove') ? Promise.resolve({ code: 1, stderr: 'Permission denied', stdout: '' }) : exec(command, args, options)
  expect(await cleanMergedBranch(run, target, true)).toContain('Permission denied')
  await expect(access(target.worktree)).resolves.toBeUndefined()
  expect(await git('branch', '--list', target.branch)).toContain(target.branch)
})

it('omits unmerged branches and reports merged branches without a durable diff', async () => {
  const { git, target } = await checkout()
  const older = join(target.root, '..', 'older-worker')
  await git('worktree', 'add', '-b', 'moxy/older-worker', older)
  await gitOk(exec, target.worktree, ['add', '.'])
  await gitOk(exec, target.worktree, ['commit', '-qm', 'Unmerged edit'])
  expect(await pruneRepo(exec, target.root, true)).toEqual([
    expect.stringMatching(/^Skipped moxy\/older-worker and worktree .*older-worker: no durable diff from a verified merge$/),
  ])
  await expect(access(older)).resolves.toBeUndefined()
  expect(await git('branch', '--list', 'moxy/*', '--format=%(refname:short)')).toBe('moxy/older-worker\nmoxy/worker')
})

it('removes a verified branch whose checkout is already gone', async () => {
  const { git, target } = await mergedCheckout()
  await git('worktree', 'remove', target.worktree)
  expect(await pruneRepo(exec, target.root, true)).toEqual(['Removed moxy/worker'])
  expect(await git('branch', '--list', target.branch)).toBe('')
})

it('keeps unrelated stale registrations when pruning a verified branch', async () => {
  const { git, target } = await mergedCheckout()
  const personal = join(target.root, '..', 'personal')
  await git('worktree', 'add', '-b', 'personal', personal)
  await rename(personal, `${personal}-moved`)
  await git('config', 'gc.worktreePruneExpire', 'now')

  expect(await pruneRepo(exec, target.root, true)).toEqual([
    expect.stringContaining('left unrelated stale worktree registrations in place'),
  ])
  expect(await git('worktree', 'list', '--porcelain')).toContain('branch refs/heads/personal')
  expect(await git('branch', '--list', target.branch)).toBe('')
})
