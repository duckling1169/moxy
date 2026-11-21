import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test } from 'vitest'

import { checkBundleSize } from '../../scripts/check-bundle-size.js'

const homes: string[] = []
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true })
})

async function stagedDist(entrySize: number, lazySize = 0) {
  const dir = await mkdtemp(join(tmpdir(), 'moxy-bundle-budget-'))
  homes.push(dir)
  await mkdir(join(dir, 'assets'), { recursive: true })
  await writeFile(dir + '/index.html', '<script type="module" crossorigin src="/assets/index-abc12345.js"></script>')
  await writeFile(join(dir, 'assets/index-abc12345.js'), 'x'.repeat(entrySize))
  if (lazySize) await writeFile(join(dir, 'assets/mermaid-lazy1234.js'), 'y'.repeat(lazySize))
  return dir
}

test('checks only the main web entry chunk against the size budget', async () => {
  const dir = await stagedDist(100, 50_000)
  await expect(checkBundleSize(dir, 120)).resolves.toMatchObject({ file: '/assets/index-abc12345.js', bytes: 100 })
  await expect(checkBundleSize(dir, 80)).rejects.toThrow('exceeding budget')
})
