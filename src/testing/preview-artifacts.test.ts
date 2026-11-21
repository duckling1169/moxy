import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { afterEach, expect, test } from 'vitest'
import { publishPreview } from '../../scripts/preview-artifacts.js'

const homes: string[] = []
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true })
})

async function fixture() {
  const home = await mkdtemp(join(tmpdir(), 'moxy-preview-publish-'))
  homes.push(home)
  const source = join(home, 'stage')
  const target = join(home, 'served')
  await mkdir(join(source, 'assets'), { recursive: true })
  await mkdir(join(target, 'assets'), { recursive: true })
  await writeFile(join(target, 'index.html'), 'Live document')
  await writeFile(join(target, 'assets/live.js'), 'Live code')
  await writeFile(join(source, 'index.html'), '<script src="/preview/assets/sample-12345678.js"></script>')
  await writeFile(join(source, 'build.json'), JSON.stringify({ revision: 'abc123', source: 'feature' }))
  await writeFile(join(source, 'assets/sample-12345678.js'), 'Sample code')
  return { home, source, target }
}

test('publishes only preview, retains old assets and preserves the last document on invalid staging', async () => {
  const { source, target } = await fixture()
  await publishPreview(source, target)
  expect(await readFile(join(target, 'index.html'), 'utf8')).toBe('Live document')
  expect(await readFile(join(target, 'assets/live.js'), 'utf8')).toBe('Live code')
  const preview = join(target, 'preview/index.html')
  const document = await readFile(preview, 'utf8')
  await writeFile(join(source, 'index.html'), '<script src="/assets/live.js"></script>')
  await expect(publishPreview(source, target)).rejects.toThrow('only staged /preview/assets/')
  expect(await readFile(preview, 'utf8')).toBe(document)
  await writeFile(join(source, 'index.html'), '<script src="/preview/assets/new-12345678.js"></script>')
  await writeFile(join(source, 'assets/new-12345678.js'), 'New code')
  await publishPreview(source, target)
  expect(await readFile(join(target, 'preview/assets/sample-12345678.js'), 'utf8')).toBe('Sample code')
  expect(await readFile(preview, 'utf8')).toContain('new-12345678.js')
})

test('rejects relative publication targets and junction escapes before writing assets', async () => {
  const { home, source, target } = await fixture()
  await expect(publishPreview(source, 'web/dist')).rejects.toThrow('explicit absolute')
  const outside = join(home, 'outside')
  await mkdir(outside)
  await symlink(outside, join(target, 'preview'), 'junction')
  await expect(publishPreview(source, target)).rejects.toThrow('escapes')
  await expect(readFile(join(outside, 'index.html'))).rejects.toThrow()
})

test('rejects asset collisions without replacing the usable document', async () => {
  const { source, target } = await fixture()
  await publishPreview(source, target)
  const preview = join(target, 'preview/index.html')
  const document = await readFile(preview, 'utf8')
  await writeFile(join(source, 'assets/sample-12345678.js'), 'Different bytes')
  await expect(publishPreview(source, target)).rejects.toThrow('Asset collision')
  expect(await readFile(preview, 'utf8')).toBe(document)
})

test('ordinary production builds preserve an independently published preview', async () => {
  const { source, target } = await fixture()
  await publishPreview(source, target)
  const preview = join(target, 'preview/index.html')
  const document = await readFile(preview, 'utf8')
  await build({
    configFile: fileURLToPath(new URL('../../web/vite.config.ts', import.meta.url)),
    logLevel: 'silent',
    build: { outDir: target },
  })
  expect(await readFile(preview, 'utf8')).toBe(document)
  expect(await readFile(join(target, 'preview/assets/sample-12345678.js'), 'utf8')).toBe('Sample code')
  expect(await readFile(join(target, 'index.html'), 'utf8')).toContain('<title>Moxy</title>')
})
