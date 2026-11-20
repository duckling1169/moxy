import { expect, test } from '@playwright/test'

test('Learn preview is isolated and supports practice', async ({ page }, testInfo) => {
  await page.goto('/')
  await expect(page.getByText('Learn preview')).toHaveCount(0)
  await page.goto('/?preview=learn')
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await page.getByRole('button', { name: /Perron/ }).click()
  await expect(page.getByText('Understand when repeated transitions converge')).toBeVisible()
  await page.getByRole('button', { name: /Steady distribution/ }).click()
  await expect(page.getByText('Evidence', { exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Your response' }).fill("I don't know")
  await page.getByRole('button', { name: 'Send response' }).click()
  await expect(page.getByText(/Start with one step/)).toBeVisible()
  if (testInfo.project.name === 'desktop') {
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Exit focus' })).toBeVisible()
    await page.getByRole('button', { name: 'Exit focus' }).click()
  } else {
    await page.getByRole('button', { name: 'Back to tracks' }).click()
    await expect(page.getByRole('region', { name: 'Learn preview' }).getByText('Due review')).toBeVisible()
  }
})

test('captures Learn at desktop and phone widths', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop')
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/?preview=learn')
    if (width < 768) await page.getByRole('button', { name: 'Learn', exact: true }).click()
    await page.getByRole('button', { name: /Perron/ }).click()
    await expect(page.getByText('Understand when repeated transitions converge')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `test-results/learn-${width}.png` })
  }
})

test('Bayes practice and recall stay on topic without grading answers', async ({ page }, testInfo) => {
  await page.goto('/?preview=learn')
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await page.getByRole('button', { name: /Understanding Bayes/ }).click()
  const pane = page.getByRole('region', { name: 'Learn preview' })
  await expect(pane.getByText('Active practice', { exact: true })).toBeVisible()
  await expect(pane.getByText(/prior probability/i).first()).toBeVisible()
  await pane.getByRole('button', { name: 'Reference' }).click()
  await expect(pane.getByText(/transition matrix/i)).toHaveCount(0)
  await pane.getByRole('textbox', { name: 'Your response' }).fill('makes sense')
  await pane.getByRole('button', { name: 'Send response' }).click()
  await expect(pane.getByText('Sample feedback')).toBeVisible()
  await expect(pane.getByText(/Good start|Recall due tomorrow/)).toHaveCount(0)
  if (testInfo.project.name === 'mobile') await pane.getByRole('button', { name: 'Back to tracks' }).click()
  await page
    .getByRole('button', { name: /Bayes.*Recall/ })
    .filter({ visible: true })
    .click()
  await expect(pane.getByText('Fresh recall', { exact: true })).toBeVisible()
  await expect(pane.getByText(/Steady distribution|transition matrix/i)).toHaveCount(0)
})

test('custom tracks retain fields and duplicate goals separately', async ({ page }, testInfo) => {
  await page.goto('/?preview=learn')
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Learn', exact: true }).click()
  const list =
    testInfo.project.name === 'mobile' ? page.getByRole('region', { name: 'Learn preview' }) : page.getByLabel('Tasks and workers')
  for (const background of ['First background', 'Second background']) {
    await list.getByRole('button', { name: '+ New track' }).click()
    await list.getByLabel('Goal', { exact: true }).fill('Learn pottery')
    await list.getByLabel(/Background/).fill(background)
    await list.getByLabel(/Source/).fill('Clay notes')
    await list.getByRole('combobox').selectOption({ label: 'Preview model · lighter' })
    await list.getByRole('button', { name: 'Create track' }).click()
    const pane = page.getByRole('region', { name: 'Learn preview' })
    await expect(pane.getByText(background)).toBeVisible()
    await expect(pane.getByText('Clay notes')).toBeVisible()
    await expect(pane.getByText('Preview model · lighter')).toBeVisible()
    await pane.getByRole('textbox', { name: 'Your response' }).fill('anything')
    await pane.getByRole('button', { name: 'Send response' }).click()
    await expect(pane.getByText(/transition matrix|Steady distribution|Good start/i)).toHaveCount(0)
    if (testInfo.project.name === 'mobile') await pane.getByRole('button', { name: 'Back to tracks' }).click()
  }
  const choices = list.getByRole('button', { name: 'Learn pottery', exact: true })
  await expect(choices).toHaveCount(2)
  await choices.first().click()
  await expect(page.getByRole('region', { name: 'Learn preview' }).getByText('First background')).toBeVisible()
})

test('desktop Learn navigation resets focus and settings', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop')
  await page.goto('/?preview=learn')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: /Perron/ }).click()
  await expect(page.getByRole('region', { name: 'Settings' })).toBeHidden()
  await page.getByRole('button', { name: 'Focus', exact: true }).click()
  await page.getByRole('button', { name: 'Upgrade Vite to 8' }).click()
  await expect(page.getByRole('button', { name: 'Exit focus' })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible()
  await page.getByRole('button', { name: /Perron/ }).click()
  await page.getByRole('button', { name: 'Focus', exact: true }).click()
  await page.getByRole('button', { name: 'Hide inspector' }).click()
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  await page.getByRole('button', { name: 'Show inspector' }).click()
  await expect(page.getByRole('button', { name: 'Focus', exact: true })).toBeVisible()
})
