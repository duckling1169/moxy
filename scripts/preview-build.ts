import { writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { exec } from '../src/shared/exec.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const revision = await exec('git', ['rev-parse', 'HEAD'], { cwd: root })
const status = await exec('git', ['status', '--porcelain'], { cwd: root })
if (revision.code || status.code) throw new Error('Cannot identify the preview source revision.')
const metadata = {
  revision: `${revision.stdout.trim()}${status.stdout.trim() ? '-dirty' : ''}`,
  source: basename(resolve(root)),
  builtAt: new Date().toISOString(),
}
await build({
  configFile: resolve(root, 'web/vite.config.ts'),
  mode: 'sandbox',
  define: {
    'import.meta.env.VITE_PREVIEW_REVISION': JSON.stringify(metadata.revision),
    'import.meta.env.VITE_PREVIEW_SOURCE': JSON.stringify(metadata.source),
    'import.meta.env.VITE_PREVIEW_BUILT_AT': JSON.stringify(metadata.builtAt),
  },
})
await writeFile(resolve(root, 'web/preview-dist/build.json'), `${JSON.stringify(metadata, null, 2)}\n`)
console.log(`Staged Preview: ${metadata.source} ${metadata.revision} at ${metadata.builtAt}`)
