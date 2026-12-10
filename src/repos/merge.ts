import { errorText, lastLine } from '../shared/errors.js'
import { exec as defaultExec } from '../shared/exec.js'
import type { Exec } from '../shared/exec.js'
import type { Log } from '../shared/log.js'
import { cleanMergedBranch } from './cleanup.js'
import { commitsAhead, verifyCheckout } from './checkout.js'
import { git, gitOk } from './git.js'
import { gitPaths, parseStatusFiles } from './git-parse.js'
import { recordedMerge, recordMerge } from './merged-ref.js'

export type MergeRequest = { repoRoot: string; base: string; baseCommit: string; branch: string; worktree: string; title: string }

type MergeOutcome = { revision: string; verified: boolean; replayed?: boolean }

export class Merger {
  private readonly queues = new Map<string, Promise<unknown>>()

  constructor(
    private readonly run: Exec = defaultExec,
    private readonly log: Log = console.warn,
  ) {}

  merge(request: MergeRequest): Promise<MergeOutcome> {
    const merged = (this.queues.get(request.repoRoot) ?? Promise.resolve()).then(() => this.runMerge(request))
    this.queues.set(
      request.repoRoot,
      merged.catch(() => undefined),
    )
    return merged
  }

  async cleanup({ repoRoot: root, base, branch, worktree }: MergeRequest): Promise<void> {
    this.log(`${root}: ${await cleanMergedBranch(this.run, { root, base, branch, worktree }, true)}`)
  }

  private async runMerge(request: MergeRequest): Promise<MergeOutcome> {
    const root = request.repoRoot
    const previous = await recordedMerge(this.run, root, request.branch)
    if (previous) return { revision: previous, verified: false, replayed: true }
    await verifyCheckout(this.run, request)
    await this.commitWorktree(request.worktree, request.title)
    if ((await commitsAhead(this.run, request.worktree, request.baseCommit)) === 0) throw new Error('no changes to merge')
    await this.checkBase(request)
    const [tip, firstParent] = await Promise.all([
      gitOk(this.run, root, ['rev-parse', '--verify', `refs/heads/${request.branch}`]),
      gitOk(this.run, root, ['rev-parse', 'HEAD']),
    ])
    const ancestor = await git(this.run, root, ['merge-base', '--is-ancestor', tip, firstParent])
    if (ancestor.code === 0) return { revision: firstParent, verified: false }
    if (ancestor.code !== 1) throw new Error(`could not check ancestry of ${request.branch}: ${ancestor.stderr.trim()}`)
    const revision = await this.mergeBranch(request, tip)
    const verified = await this.saveVerifiedMerge(request, { tip, revision, firstParent })
    return { revision, verified }
  }

  private async checkBase(request: MergeRequest): Promise<void> {
    const root = request.repoRoot
    const branch = await git(this.run, root, ['symbolic-ref', '-q', '--short', 'HEAD'])
    if (branch.code !== 0) throw new Error(`${root} is not on a branch; check out ${request.base} first`)
    if (branch.stdout !== request.base) throw new Error(`${root} is on ${branch.stdout}, not ${request.base}`)
    const dirty = parseStatusFiles(await gitOk(this.run, root, ['status', '--porcelain', '-z', '--untracked-files=no']))
    if (dirty.length) throw new Error(`${root} has uncommitted changes: ${dirty.join(', ')}`)
  }

  private async saveVerifiedMerge(request: MergeRequest, merge: { tip: string; revision: string; firstParent: string }): Promise<boolean> {
    try {
      const parents = await gitOk(this.run, request.repoRoot, ['show', '-s', '--format=%P', merge.revision])
      if (parents !== `${merge.firstParent} ${merge.tip}`) throw new Error('merge parents do not match the delivery and worker tips')
      await recordMerge(this.run, request.repoRoot, { branch: request.branch, revision: merge.revision })
      return true
    } catch (error) {
      this.log(`kept ${request.branch}: could not record verified merge: ${errorText(error)}`)
      return false
    }
  }

  private async mergeBranch(request: MergeRequest, tip: string): Promise<string> {
    const root = request.repoRoot
    const merged = await git(this.run, root, ['merge', '--no-ff', '--no-edit', '-m', `Merge ${request.branch}: ${request.title}`, tip])
    if (merged.code === 0) return gitOk(this.run, root, ['rev-parse', 'HEAD'])
    const conflicts = gitPaths(await gitOk(this.run, root, ['diff', '--name-only', '-z', '--diff-filter=U']))
    await git(this.run, root, ['merge', '--abort'])
    throw new Error(
      conflicts.length
        ? `${request.branch} conflicts with ${request.base} in ${conflicts.join(', ')}`
        : `git merge ${request.branch} failed: ${lastLine(merged.stderr || merged.stdout)}`,
    )
  }

  private async commitWorktree(worktree: string, title: string): Promise<void> {
    if (!(await gitOk(this.run, worktree, ['status', '--porcelain', '--untracked-files=all']))) return
    await gitOk(this.run, worktree, ['add', '-A'])
    await gitOk(this.run, worktree, ['commit', '-q', '-m', title])
  }
}
