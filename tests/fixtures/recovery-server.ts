import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect } from '@playwright/test'
import { build } from 'vite'

import { createPreviewProxy } from '../../scripts/preview-proxy.js'
import { spawnPiped } from '../../src/shared/exec.js'
import { freePort } from '../../src/shared/ports.js'

const LOGIN = 'recovery@example.com'

export async function buildRecoveryBundle(outDir: string) {
  await build({
    configFile: resolve('web/vite.config.ts'),
    logLevel: 'error',
    build: { outDir },
    plugins: [
      {
        name: 'recovery-build-marker',
        transform: (code, id) => (id.endsWith('/web/src/main.tsx') ? `${code}\ndocument.title = 'Moxy after restart'` : undefined),
      },
    ],
  })
}

export async function recoveryServer(folder: string) {
  const home = join(folder, 'home')
  await mkdir(home, { recursive: true })
  const port = await freePort()
  const proxy = createPreviewProxy(LOGIN).server(port)
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const address = proxy.address()
  if (typeof address !== 'object' || !address) throw new Error('Missing recovery proxy address')
  const url = `http://127.0.0.1:${address.port}`
  let stopChild: (() => Promise<void>) | undefined

  const kill = async () => {
    await stopChild?.()
    stopChild = undefined
  }

  return {
    url,
    kill,
    async start(staticDir: string, message = '') {
      const script = fileURLToPath(new URL('./recovery-daemon.ts', import.meta.url))
      const child = spawnPiped(process.execPath, ['--import', 'tsx', script, home, staticDir, String(port), LOGIN, message])
      const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
      stopChild = async () => {
        child.kill()
        await closed
      }
      child.stdout.resume()
      child.stderr.pipe(process.stderr, { end: false })
      await once(child, 'spawn')
      await expect.poll(async () => (await fetch(`${url}/health`)).status, { timeout: 10_000 }).toBe(200)
    },
    async close() {
      await kill()
      proxy.closeAllConnections()
      await new Promise<void>((resolve, reject) => proxy.close(error => (error ? reject(error) : resolve())))
    },
  }
}
