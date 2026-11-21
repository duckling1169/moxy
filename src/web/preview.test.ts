import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { temporaryHome } from '../testing/harness.js'
import { startTestMoxy, webCall as call } from '../testing/test-moxy.js'

test('serves nested preview assets behind identity checks and rejects path and junction escapes', async () => {
  const home = await temporaryHome()
  const staticDir = join(home, 'dist')
  await mkdir(join(staticDir, 'preview/assets'), { recursive: true })
  await writeFile(join(staticDir, 'preview/index.html'), '<title>Preview</title>')
  await writeFile(join(staticDir, 'preview/assets/sample.js'), 'sample')
  const outside = join(home, 'outside')
  await mkdir(outside)
  await writeFile(join(outside, 'secret.txt'), 'private')
  await symlink(outside, join(staticDir, 'preview/escape'), 'junction')
  const moxy = await startTestMoxy({ staticDir })
  for (const path of ['/preview/index.html?preview=learn', '/preview/assets/sample.js']) {
    expect((await call(moxy, path, { headers: { 'Tailscale-User-Login': '' } })).status).toBe(401)
    expect((await call(moxy, path, { headers: { 'Tailscale-User-Login': 'outsider@example.com' } })).status).toBe(403)
    expect((await call(moxy, path)).status).toBe(200)
  }
  for (const path of ['/preview/escape/secret.txt', '/preview/%2e%2e%2foutside/secret.txt', '/preview/%5coutside/secret.txt']) {
    expect((await call(moxy, path)).status).toBe(404)
  }
})
