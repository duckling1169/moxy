import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const MAX_ENTRY_BYTES = 1_000_000
const ENTRY_SCRIPT = /<script\s[^>]*type="module"[^>]*\bsrc="(\/assets\/[^"]+\.js)"/

const kb = (bytes: number) => `${(bytes / 1000).toFixed(2)} kB`

export async function checkBundleSize(
  distDir: string,
  maxBytes = MAX_ENTRY_BYTES,
): Promise<{ file: string; bytes: number; gzipBytes: number }> {
  const html = await readFile(join(distDir, 'index.html'), 'utf8')
  const entry = ENTRY_SCRIPT.exec(html)?.[1]
  if (!entry) throw new Error('Could not find the main module entry script in web/dist/index.html.')
  const content = await readFile(join(distDir, entry.slice(1)))
  const bytes = content.byteLength
  const gzipBytes = gzipSync(content).byteLength
  if (bytes > maxBytes) {
    throw new Error(`Web entry bundle ${entry} is ${kb(bytes)} (${bytes} B), exceeding budget ${kb(maxBytes)} (${maxBytes} B).`)
  }
  return { file: entry, bytes, gzipBytes }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const distDir = fileURLToPath(new URL('../web/dist', import.meta.url))
  const { file, bytes, gzipBytes } = await checkBundleSize(distDir)
  console.log(`Web entry bundle: ${file} ${kb(bytes)} / ${kb(MAX_ENTRY_BYTES)} max (gzip ${kb(gzipBytes)})`)
}
