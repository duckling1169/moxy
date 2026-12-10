import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const out = fileURLToPath(new URL('..', import.meta.url))
const server = await createServer({ configFile: `${root}vite.config.ts` })
await server.listen()
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:18811/'
const browser = await chromium.launch()
for (const [name, width] of [['phone', 390], ['desktop', 1000]] as const) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 2, colorScheme: 'dark' })
  for (const kind of ['ack', 'result', 'review', 'audit']) {
    await page.goto(`${url}?kind=${kind}`)
    await page.waitForSelector('section p')
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}${kind}-${name}.png`, fullPage: true })
  }
  await page.close()
}
await browser.close()
await server.close()
