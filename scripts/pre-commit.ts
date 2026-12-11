import { execFileSync, spawnSync } from 'node:child_process'
import { scanAddedLine, scanFilename } from './secret-scan.js'

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' })
const files = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean)
let failed = false
const report = (file: string, line: number, matches: string[]) => {
  for (const match of matches) {
    console.error(`${file}:${line}: ${match}`)
    failed = true
  }
}
for (const file of files) {
  for (const match of scanFilename(file)) {
    console.error(`${file}:1: ${match}`)
    failed = true
  }
  const diff = git('diff', '--cached', '--no-ext-diff', '--unified=0', '--', file)
  let line = 0
  for (const text of diff.split('\n')) {
    const hunk = /^@@ .* \+(\d+)/.exec(text)
    if (hunk) line = Number(hunk[1])
    else if (text.startsWith('+') && !text.startsWith('+++')) {
      report(file, line, scanAddedLine(file, text.slice(1)))
      line++
    } else if (text.startsWith(' ')) line++
  }
}
const run = (args: string[]) => {
  if (spawnSync(process.execPath, args, { stdio: 'inherit' }).status !== 0) failed = true
}
if (files.length) run(['node_modules/prettier/bin/prettier.cjs', '--check', '--ignore-unknown', ...files])
const lintFiles = files.filter(file => /\.[cm]?[jt]sx?$/.test(file))
if (lintFiles.length) run(['node_modules/eslint/bin/eslint.js', ...lintFiles])
if (failed) process.exitCode = 1
