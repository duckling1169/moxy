import { expect, test } from '@playwright/test'

import type { LearnChatState } from '../src/contracts/learn.js'

test('Learn renders saved equations and keeps long display math inside the message', async ({ page }, testInfo) => {
  const width = testInfo.project.name === 'mobile' ? 390 : 820
  await page.setViewportSize({ width, height: width === 390 ? 844 : 1180 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.route('**/api/learn/chats/home', async route => {
    const response = await route.fetch()
    const chat = (await response.json()) as LearnChatState
    const at = new Date().toISOString()
    chat.entries = [
      {
        role: 'orchestrator',
        turn: {
          id: 999,
          engine: 'claude',
          model: 'preview-opus',
          effort: 'high',
          status: 'completed',
          output: [
            String.raw`The \(\text{slope} \approx 1.33\) in this example.`,
            String.raw`\[ m = \frac{y_2 - y_1}{x_2 - x_1} = \frac{6 - 2}{4 - 1} = \frac{4}{3} \approx 1.33 \]`,
            String.raw`$$\begin{aligned}y - 2 &= \frac{4}{3}(x-1) \\ y &= \frac{4}{3}x + \frac{2}{3}\end{aligned}$$`,
            'A pair of tickets costs $5 and $10.',
          ].join('\n\n'),
          error: null,
          startedAt: at,
          endedAt: at,
          retried: false,
          recovery: null,
        },
      },
    ]
    await route.fulfill({ response, json: chat })
  })
  await page.goto('/#/learn')
  await page.getByRole('banner').getByRole('button', { name: 'Hide map' }).click()
  const reply = page.getByRole('region', { name: 'Learn', exact: true }).getByTestId('moxy-message').last()
  await expect(reply.locator('math mtext')).toHaveText('slope')
  const equation = reply.locator('.markdown-math-display').first()
  await expect(equation.locator('mfrac')).toHaveCount(3)
  await expect(equation).toHaveCSS('overflow-x', 'auto')
  await expect(reply.locator('math mtable mtr')).toHaveCount(2)
  await expect(reply.getByText('A pair of tickets costs $5 and $10.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  if (width === 820) await reply.hover()
  await page.screenshot({ path: `test-results/learn-math-${width}.png` })
})
