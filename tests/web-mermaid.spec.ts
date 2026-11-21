import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import type { Snapshot } from '../src/contracts/api.js'
import { isMobile } from './viewport.js'

function appendTurn(snapshot: Snapshot, id: number, output: string): Snapshot {
  const at = new Date().toISOString()
  return {
    ...snapshot,
    conversation: [
      ...snapshot.conversation,
      {
        role: 'orchestrator',
        turn: {
          id,
          engine: 'codex',
          model: 'gpt-5.5',
          effort: 'high',
          status: 'completed',
          output,
          error: null,
          startedAt: at,
          endedAt: at,
          retried: false,
          recovery: null,
        },
      },
    ],
  }
}

async function openWithOutput(page: Page, output: string) {
  const base = (await (await page.request.get('/api/state')).json()) as Snapshot
  const snapshot = appendTurn(base, 1001, output)
  await page.addInitScript(initial => {
    class MermaidPreviewEvents extends EventTarget {
      constructor() {
        super()
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('state', { data: JSON.stringify(initial) })))
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: MermaidPreviewEvents })
  }, snapshot)
  await page.goto('/')
}

test('mermaid blocks render flowchart and xychart-beta SVGs, fall back on syntax errors, and scroll wide diagrams on mobile', async ({
  page,
}) => {
  const output = [
    'Architecture and latency overview:',
    '',
    '```mermaid',
    'flowchart LR',
    '  Client[Mobile Client] --> Gateway[Tailscale Gateway] --> Queue[Orchestrator Queue] --> WorkerA[Codex Worker] --> Merge[Git Merge] --> Verify[Playwright Suite] --> Notify[Push Notification]',
    '```',
    '',
    '```mermaid',
    'xychart-beta',
    '  title "Turn Duration (s)"',
    '  x-axis [Mon, Tue, Wed, Thu]',
    '  y-axis "Seconds" 0 --> 60',
    '  bar [18, 24, 15, 31]',
    '  line [16, 22, 14, 28]',
    '```',
    '',
    '```mermaid',
    'sequenceDiagram',
    '  User->>Moxy: Add charts',
    '  Moxy->>Worker: Build mermaid',
    '  Worker-->>User: Done',
    '```',
    '',
    '```mermaid',
    'pie title Effort Share',
    '  "Frontend" : 65',
    '  "Tests" : 25',
    '  "Prompt" : 10',
    '```',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> --> B',
    '```',
    '',
    '```mermaid',
    'flowchart TD',
    '  Streaming --> Incomplete',
  ].join('\n')

  await openWithOutput(page, output)

  const message = page.getByTestId('moxy-message').last()
  const diagrams = message.getByTestId('mermaid-diagram')
  await expect(diagrams).toHaveCount(4, { timeout: 15_000 })

  const svgs = diagrams.locator('svg')
  await expect(svgs).toHaveCount(4)
  for (let index = 0; index < 4; index++) {
    const box = await svgs.nth(index).boundingBox()
    expect(box?.width ?? 0).toBeGreaterThan(100)
    expect(box?.height ?? 0).toBeGreaterThan(40)
  }

  const errorBlock = message.getByTestId('mermaid-error')
  await expect(errorBlock).toBeVisible()
  await expect(errorBlock.locator('pre code')).toContainText('A --> --> B')
  await expect(errorBlock.getByRole('status')).toContainText('Mermaid syntax error:')
  await expect(errorBlock.locator('svg')).toHaveCount(0)
  await expect(page.locator('svg[aria-roledescription="error"]')).toHaveCount(0)

  await expect(message.locator('pre code').last()).toContainText('Streaming --> Incomplete')

  const layout = await diagrams.first().evaluate(node => ({
    overflowX: getComputedStyle(node).overflowX,
    scrollWidth: node.scrollWidth,
    clientWidth: node.clientWidth,
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }))
  expect(layout.overflowX).toBe('auto')
  expect(layout.docOverflow).toBe(0)
  if (isMobile(page)) {
    expect(layout.scrollWidth).toBeGreaterThan(layout.clientWidth)
  }
})
