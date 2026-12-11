import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const prompt = `Review this diff before it's pushed to a public repo. Report only blocking problems: leaked secrets or personal info, broken logic, a test or check that was disabled, or dead code left after a refactor. One line each, with file:line. If nothing blocks, make the first line of your reply exactly "OK"; anything you add after that line is treated as a non-blocking note.`
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const refs = readFileSync(0, 'utf8').trim().split('\n').filter(Boolean)
const diffs: string[] = []
try {
  for (const ref of refs) {
    const [, local, , remote] = ref.split(' ')
    if (!local || !remote) throw new Error('Invalid push ref')
    if (/^0+$/.test(local)) continue
    if (/^0+$/.test(remote)) {
      diffs.push(git('diff', 'origin/main', local))
    } else diffs.push(git('diff', remote, local))
  }
  if (!refs.length) diffs.push(git('diff', 'origin/main', 'HEAD'))
} catch {
  try {
    diffs.push(git('diff', 'origin/main', 'HEAD'))
  } catch {
    console.error('Warning: could not obtain push diff; skipping review.')
  }
}
let diff = diffs.join('\n')
if (!diff.trim()) {
  console.error('Warning: empty push diff; skipping review.')
} else {
  if (diff.length > 200_000) {
    console.error('Warning: push diff truncated to 200000 characters.')
    diff = diff.slice(0, 200_000)
  }
  const result = spawnSync('claude -p --model haiku', {
    encoding: 'utf8',
    input: `${prompt}\n\n${diff}`,
    shell: true,
  })
  if (result.error || result.status !== 0) console.error('Warning: Claude review unavailable; allowing push.')
  else {
    // A reply whose first line is exactly "OK" passes; anything after it is a non-blocking note.
    // Any other reply blocks, so a finding without a file:line still stops the push.
    const [first = '', ...rest] = result.stdout.trim().split(/\r?\n/)
    const notes = rest.join('\n').trim()
    if (first.trim() !== 'OK') {
      console.error(result.stdout.trim())
      process.exitCode = 1
    } else if (notes) console.error(`Review note (not blocking):\n${notes}`)
  }
}
