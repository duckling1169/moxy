import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CODE_FILE = /\.(ts|tsx|js|mjs|cjs|css)$/
const TEST_FILE = /\.test\.(ts|tsx|js|mjs|cjs)$/

function walk(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walk(full))
    else if (CODE_FILE.test(entry.name)) files.push(full)
  }
  return files
}

function countLines(files: readonly string[]): number {
  return files.reduce((total, file) => {
    const content = readFileSync(file, 'utf8')
    return total + (content.length === 0 ? 0 : content.split(/\r?\n/).length)
  }, 0)
}

const root = fileURLToPath(new URL('../', import.meta.url))
const srcAll = walk(join(root, 'src'))
const webAll = walk(join(root, 'web', 'src'))
const testsAll = walk(join(root, 'tests'))

const areas: readonly [string, readonly string[]][] = [
  ['backend src/ (no tests)', srcAll.filter(file => !TEST_FILE.test(file))],
  ['web/src/ (no tests)', webAll.filter(file => !TEST_FILE.test(file))],
  ['tests', [...srcAll.filter(file => TEST_FILE.test(file)), ...webAll.filter(file => TEST_FILE.test(file)), ...testsAll]],
]

console.log('Line counts:')
for (const [label, files] of areas) {
  console.log(`  ${label.padEnd(25)} ${String(countLines(files)).padStart(6)} lines (${files.length} files)`)
}
