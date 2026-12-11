import { expect, test } from '@playwright/test'

import type { Snapshot } from '../src/contracts/api.js'
import { isMobile, showTasks } from './viewport.js'

test('URL routes restore tasks, workers, limits and settings across back, forward and reload', async ({ page }) => {
  await page.goto('/')
  await showTasks(page)
  await page.getByRole('button', { name: 'Departures board pagination' }).click()
  await expect(page).toHaveURL(/#\/tasks\/pagination$/)
  const details = page.getByRole('complementary', { name: 'Details' })
  await expect(details.getByText(/npm test, then/)).toBeVisible()

  await details.getByRole('button', { name: /Pagination URL state/ }).click()
  await expect(page).toHaveURL(/#\/workers\/codex-pagination$/)
  await expect(details.getByText('is not assignable to type').first()).toBeVisible()

  await page.reload()
  await expect(details.getByText('is not assignable to type').first()).toBeVisible()

  await page.goBack()
  await expect(page).toHaveURL(/#\/tasks\/pagination$/)
  await expect(details.getByText(/npm test, then/)).toBeVisible()

  await page.goForward()
  await expect(page).toHaveURL(/#\/workers\/codex-pagination$/)
  await expect(details.getByText('is not assignable to type').first()).toBeVisible()

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL(/#\/settings$/)
  await page.reload()
  await expect(page.getByRole('region', { name: 'Settings' })).toBeVisible()

  await page.goto('/#/quota')
  await expect(page.getByRole('region', { name: 'Engine limits' }).filter({ visible: true })).toBeVisible()
})

test('markdown tables pad columns, respect GFM alignment and scroll inside narrow screens', async ({ page }) => {
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  const at = new Date().toISOString()
  snapshot.conversation = [
    ...snapshot.conversation,
    {
      role: 'orchestrator',
      turn: {
        id: 999,
        engine: 'codex',
        model: 'gpt-5.5',
        effort: 'high',
        status: 'completed',
        output: [
          'Summary of changes:',
          '',
          '| Area | Status | Added | Removed | Notes |',
          '| :--- | :---: | ---: | ---: | :--- |',
          '| Source (not tests) | Ready | 2,204 | 812 | Refactored panels and route state |',
          '| Tests | Ready | 418 | 96 | Added table and URL navigation coverage |',
        ].join('\n'),
        error: null,
        startedAt: at,
        endedAt: at,
        retried: false,
        recovery: null,
      },
    },
  ]
  await page.addInitScript(initial => {
    class TablePreviewEvents extends EventTarget {
      constructor() {
        super()
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('state', { data: JSON.stringify(initial) })))
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: TablePreviewEvents })
  }, snapshot)
  await page.goto('/')
  const table = page.getByTestId('moxy-message').locator('table').last()
  await expect(table).toBeVisible()

  const geometry = await table.evaluate(node => {
    const wrapper = node.parentElement
    const thead = node.querySelector('thead')
    const tbody = node.querySelector('tbody')
    if (!wrapper || !thead || !tbody) throw new Error('Expected wrapped markdown table')
    const rows = [...node.querySelectorAll('tr')].map(row =>
      [...row.querySelectorAll('th, td')].map(cell => {
        const range = document.createRange()
        range.selectNodeContents(cell)
        const textRect = range.getBoundingClientRect()
        const box = cell.getBoundingClientRect()
        const style = getComputedStyle(cell)
        return {
          text: cell.textContent.trim(),
          left: box.left,
          right: box.right,
          textLeft: textRect.left,
          textRight: textRect.right,
          paddingLeft: parseFloat(style.paddingLeft),
          paddingRight: parseFloat(style.paddingRight),
          textAlign: style.textAlign,
          fontWeight: Number(style.fontWeight),
          borderBottomWidth: parseFloat(style.borderBottomWidth),
        }
      }),
    )
    return {
      rows,
      headBg: getComputedStyle(thead).backgroundColor,
      bodyBg: getComputedStyle(tbody).backgroundColor,
      wrapperOverflowX: getComputedStyle(wrapper).overflowX,
      wrapperScrollWidth: wrapper.scrollWidth,
      wrapperClientWidth: wrapper.clientWidth,
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })

  expect(geometry.rows).toHaveLength(3)
  for (const row of geometry.rows) {
    for (const [index, cell] of row.entries()) {
      expect(cell.paddingLeft).toBeGreaterThanOrEqual(8)
      expect(cell.paddingRight).toBeGreaterThanOrEqual(8)
      const previous = index > 0 ? row[index - 1] : undefined
      if (previous) {
        expect(previous.right).toBeLessThanOrEqual(cell.left + 0.5)
        expect(previous.textRight).toBeLessThan(cell.textLeft - 8)
      }
    }
  }
  const [header, firstBody] = geometry.rows
  expect(header?.[0]?.fontWeight).toBeGreaterThanOrEqual(600)
  expect(header?.[0]?.borderBottomWidth).toBeGreaterThan(0)
  expect(geometry.headBg).not.toBe(geometry.bodyBg)
  expect(firstBody?.[0]?.textAlign).toBe('left')
  expect(firstBody?.[1]?.textAlign).toBe('center')
  expect(firstBody?.[2]?.textAlign).toBe('right')
  expect(firstBody?.[3]?.textAlign).toBe('right')
  expect(geometry.wrapperOverflowX).toBe('auto')
  expect(geometry.docOverflow).toBe(0)
  if (isMobile(page)) {
    expect(geometry.wrapperScrollWidth).toBeGreaterThan(geometry.wrapperClientWidth)
  }
  await page.screenshot({ path: `test-results/markdown-table-${isMobile(page) ? 'mobile' : 'desktop'}.png` })
})
