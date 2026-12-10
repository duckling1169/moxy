import { lstat, realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import type { FileChange, Worker, WorktreeDiff } from '../contracts/api.js'
import { exec as defaultExec } from '../shared/exec.js'
import type { Exec } from '../shared/exec.js'
import { checkoutStatus, commitsAhead, verifyCheckout } from './checkout.js'
import { git, gitOk } from './git.js'
import { basename, gitPaths, parseDiff, parseStatusFiles, slugify, UNKNOWN_COUNTS } from './git-parse.js'
import { recordedMerge, WORKER_BRANCH_PREFIX } from './merged-ref.js'

export type Repo = { root: string; base: string }

export type PlannedWorktree = { repoRoot: string; path: string; branch: string; base: string; baseCommit: string }

export type WorktreeFacts = {
  commitsAhead: number
  changedFiles: string[]
  lastCommit: { subject: string; at: string } | null
}

type WorkerCheckout = Pick<Worker, 'cwd'> & { repo: NonNullable<Worker['repo']> }

const MAX_PATCH_CHARS = 200_000
const MAX_NEW_FILES = 50
const MAX_NEW_FILE_BYTES = 256 * 1024
const DIFF = ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--numstat', '-z', '--patch']

export class Worktrees {
  constructor(private readonly run: Exec = defaultExec) {}

  async repoOf(folder: string): Promise<Repo | null> {
    const absolute = await realpath(resolve(folder))
    let commonDir: string
    try {
      commonDir = await this.git(absolute, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
    } catch {
      return null
    }
    if (basename(commonDir) !== '.git') return null
    const root = await realpath(dirname(commonDir))
    const branch = await this.git(root, ['rev-parse', '--abbrev-ref', 'HEAD'])
    const base = branch === 'HEAD' ? await this.git(root, ['rev-parse', 'HEAD']) : branch
    return { root, base }
  }

  async plan(repo: Repo, name: { engine: string; title: string; id: string }): Promise<PlannedWorktree> {
    const folder = `${slugify(name.engine, 12)}-${slugify(name.title)}-${name.id}`
    return {
      repoRoot: repo.root,
      path: join(`${repo.root}-worktrees`, folder),
      branch: `${WORKER_BRANCH_PREFIX}${folder}`,
      base: repo.base,
      baseCommit: await this.git(repo.root, ['rev-parse', repo.base]),
    }
  }

  async deliveryCommit(repoRoot: string, revision: string, base?: string): Promise<string> {
    const commit = await this.git(repoRoot, ['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`]).catch(() => {
      throw new Error(`${revision} is not a commit in ${repoRoot}`)
    })
    const ref = base
      ? `refs/heads/${base}`
      : await this.git(repoRoot, ['symbolic-ref', '--quiet', 'HEAD']).catch(() => {
          throw new Error(`check out the delivery branch in ${repoRoot} before completing the task`)
        })
    const branch = ref.slice('refs/heads/'.length)
    const tip = await this.git(repoRoot, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).catch(() => {
      throw new Error(`delivery branch ${branch} does not exist in ${repoRoot}`)
    })
    const ancestor = await git(this.run, repoRoot, ['merge-base', '--is-ancestor', commit, tip])
    if (ancestor.code === 1)
      throw new Error(`${revision} has not reached delivery branch ${branch} in ${repoRoot}; merge it before completing the task`)
    if (ancestor.code !== 0) throw new Error(`could not verify delivery branch ${branch} in ${repoRoot}: ${ancestor.stderr.trim()}`)
    return commit
  }

  async add(planned: PlannedWorktree): Promise<void> {
    await this.git(planned.repoRoot, ['worktree', 'add', '-b', planned.branch, planned.path, planned.baseCommit])
  }

  async facts(path: string, baseCommit: string): Promise<WorktreeFacts> {
    const [delivery, committed] = await Promise.all([
      this.delivery(path, baseCommit),
      this.git(path, ['diff', '--name-only', '-z', baseCommit, 'HEAD']),
    ])
    const { commitsAhead, uncommittedFiles } = delivery
    const changedFiles = [...new Set([...gitPaths(committed), ...uncommittedFiles])].sort()
    const lastCommit = commitsAhead > 0 ? await this.lastCommit(path, 'HEAD') : null
    return { commitsAhead, changedFiles, lastCommit }
  }

  verify(worker: WorkerCheckout): Promise<void> {
    return verifyCheckout(this.run, { worktree: worker.cwd, repoRoot: worker.repo.root, branch: worker.repo.branch })
  }

  statusSnapshot(root: string): Promise<Map<string, string>> {
    return checkoutStatus(this.run, root)
  }

  async delivery(path: string, baseCommit: string) {
    const [ahead, status] = await Promise.all([
      commitsAhead(this.run, path, baseCommit),
      this.git(path, ['status', '--porcelain', '-z', '--untracked-files=all']),
    ])
    return { commitsAhead: ahead, uncommittedFiles: parseStatusFiles(status) }
  }

  mergedRevision(repo: NonNullable<Worker['repo']>): Promise<string | null> {
    return recordedMerge(this.run, repo.root, repo.branch)
  }

  workerFacts(worker: WorkerCheckout): Promise<WorktreeFacts> {
    return this.withWorkerRevision(worker, async revision => {
      const { root, baseCommit } = worker.repo
      if (!revision) return this.facts(worker.cwd, baseCommit)
      const tip = `${revision}^2`
      const [ahead, changed, lastCommit] = await Promise.all([
        this.git(root, ['rev-list', '--count', `${baseCommit}..${tip}`]),
        this.git(root, ['diff', '--name-only', '-z', `${revision}^1`, revision, '--']),
        this.lastCommit(root, tip),
      ])
      return { commitsAhead: Number(ahead), changedFiles: gitPaths(changed).sort(), lastCommit }
    })
  }

  workerDiff(worker: WorkerCheckout, options: { full?: boolean } = {}): Promise<WorktreeDiff> {
    return this.withWorkerRevision(worker, async revision => {
      if (!revision) return this.diff(worker.cwd, worker.repo.baseCommit, options)
      const output = await this.trackedDiff(worker.repo.root, [`${revision}^1`, revision])
      return clipDiff(output, options.full ?? false)
    })
  }

  private async withWorkerRevision<T>(worker: WorkerCheckout, read: (revision: string | null) => Promise<T>): Promise<T> {
    const revision = await this.mergedRevision(worker.repo)
    if (revision) return read(revision)
    try {
      return await read(null)
    } catch (error) {
      const merged = await this.mergedRevision(worker.repo)
      if (!merged) throw error
      return read(merged)
    }
  }

  private async lastCommit(path: string, ref: string): Promise<NonNullable<WorktreeFacts['lastCommit']>> {
    const [subject = '', at = ''] = (await this.git(path, ['log', '-1', '--format=%s%x00%cI', ref])).split('\u0000')
    return { subject, at }
  }

  private async trackedDiff(path: string, revisions: string[]): Promise<ReturnType<typeof parseDiff>> {
    return parseDiff(await this.git(path, [...DIFF, '--raw', '--find-renames', ...revisions, '--']))
  }

  async diff(path: string, baseCommit: string, options: { full?: boolean } = {}): Promise<WorktreeDiff> {
    const [changes, untracked] = await Promise.all([
      this.trackedDiff(path, [baseCommit]),
      this.git(path, ['ls-files', '-z', '--others', '--exclude-standard']),
    ])
    const patches = [changes.patch]
    for (const [index, file] of gitPaths(untracked).entries()) {
      if (!options.full && index >= MAX_NEW_FILES) {
        changes.files.push(skippedFile(file, `more than ${MAX_NEW_FILES} new files`))
        continue
      }
      const added = await this.newFileDiff(path, file, options.full ?? false)
      changes.files.push(added.file)
      patches.push(added.patch)
    }
    return clipDiff({ files: changes.files, patch: patches.filter(Boolean).join('\n') }, options.full ?? false)
  }

  private async newFileDiff(path: string, file: string, full: boolean): Promise<{ file: FileChange; patch: string }> {
    const info = await lstat(join(path, file)).catch(() => null)
    if (!info || !(info.isFile() || info.isSymbolicLink())) return { file: skippedFile(file, 'not a readable file'), patch: '' }
    if (!full && info.size > MAX_NEW_FILE_BYTES)
      return { file: skippedFile(file, `larger than ${MAX_NEW_FILE_BYTES / 1024} KiB`), patch: '' }
    const result = await git(this.run, path, [...DIFF, '--no-index', '--', '/dev/null', file])
    if (result.code !== 0 && result.code !== 1) throw new Error(`git diff --no-index ${file}: ${result.stderr.trim()}`)
    const { files, patch } = parseDiff(result.stdout)
    const summary = files[0] ?? skippedFile(file, 'no file summary returned by git')
    return { file: { ...summary, path: file }, patch }
  }

  private git(cwd: string, args: string[]): Promise<string> {
    return gitOk(this.run, cwd, args)
  }
}

function clipDiff({ files, patch }: ReturnType<typeof parseDiff>, full: boolean): WorktreeDiff {
  const truncated = !full && patch.length > MAX_PATCH_CHARS
  return { files, patch: truncated ? patch.slice(0, MAX_PATCH_CHARS) : patch, truncated }
}

function skippedFile(path: string, skipped: string): FileChange {
  return { path, status: 'added', ...UNKNOWN_COUNTS, skipped }
}
