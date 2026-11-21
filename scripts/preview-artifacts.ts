import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

async function regularFile(path: string) {
  if (!(await lstat(path)).isFile()) throw new Error(`Expected a regular file: ${path}`)
  return readFile(path)
}

async function readStagedPreview(source: string) {
  const index = await regularFile(join(source, 'index.html'))
  const metadata = await regularFile(join(source, 'build.json'))
  const build = JSON.parse(metadata.toString()) as { revision?: string; source?: string }
  if (!build.revision || !build.source) throw new Error('Missing preview build metadata.')
  const assets = await readdir(join(source, 'assets'))
  if (!assets.length || assets.some(name => !/^[\w.-]+$/.test(name))) throw new Error('Invalid preview assets.')
  const contents = await Promise.all(assets.map(async name => ({ name, bytes: await regularFile(join(source, 'assets', name)) })))
  const references = [...index.toString().matchAll(/(?:src|href)="([^"]+)"/g)].flatMap(match => (match[1] ? [match[1]] : []))
  const validReferences =
    references.length > 0 &&
    references.every(path => path.startsWith('/preview/assets/') && assets.includes(path.slice('/preview/assets/'.length)))
  if (!validReferences) throw new Error('Preview document must reference only staged /preview/assets/ files.')
  return { index, metadata, contents }
}

async function ensureContainedDir(root: string, path: string): Promise<void> {
  await mkdir(path, { recursive: true })
  const actual = await realpath(path)
  const rel = relative(root, actual)
  if (actual !== resolve(path) || rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`Preview target escapes the served static directory: ${path}`)
  }
}

async function writeAsset(assetDir: string, name: string, bytes: Buffer): Promise<void> {
  const target = join(assetDir, name)
  try {
    await writeFile(target, bytes, { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    if (!(await regularFile(target)).equals(bytes)) throw new Error(`Asset collision: ${name}`, { cause: error })
  }
}

async function writeDocument(preview: string, name: string, bytes: Buffer): Promise<void> {
  const temporary = join(preview, `${name}.${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, join(preview, name))
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function publishPreview(source: string, staticDir: string): Promise<void> {
  if (!isAbsolute(staticDir)) throw new Error('The served static directory must be an explicit absolute path.')
  const root = await realpath(staticDir)
  await regularFile(join(root, 'index.html'))
  const { index, metadata, contents } = await readStagedPreview(source)
  const preview = join(root, 'preview')
  const assetDir = join(preview, 'assets')
  await ensureContainedDir(root, preview)
  await ensureContainedDir(root, assetDir)
  for (const { name, bytes } of contents) await writeAsset(assetDir, name, bytes)
  await writeDocument(preview, 'build.json', metadata)
  await writeDocument(preview, 'index.html', index)
}
