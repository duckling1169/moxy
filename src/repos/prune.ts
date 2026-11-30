import { errorText } from '../shared/errors.js'
import type { Exec } from '../shared/exec.js'
import { cleanMergedBranch, mergedBranches } from './cleanup.js'
import { git, gitOk } from './git.js'

async function mainBranch(run: Exec, root: string): Promise<string> {
  const origin = await git(run, root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'])
  const remoteDefault = origin.stdout.replace(/^refs\/remotes\/origin\//, '')
  const locals = await gitOk(run, root, ['for-each-ref', '--format=%(refname)', 'refs/heads'])
  const base = ['main', remoteDefault, 'master'].find(
    branch => branch && locals.split(/\r?\n/).includes(`refs/heads/${branch}`) && !branch.startsWith('moxy/'),
  )
  if (!base) throw new Error('could not identify the main branch')
  return base
}

export async function pruneRepo(run: Exec, root: string, apply: boolean): Promise<string[]> {
  try {
    const base = await mainBranch(run, root)
    const branches = await mergedBranches(run, root, base)
    if (!branches.length) return [`No moxy/ branches merged into ${base}`]
    const lines = []
    for (const branch of branches) lines.push(await cleanMergedBranch(run, { root, base, branch }, apply))
    return lines
  } catch (error) {
    return [`Skipped repository: ${errorText(error)}`]
  }
}
