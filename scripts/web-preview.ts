import { cp, mkdtemp, rm } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publishPreview } from './preview-artifacts.js'

import { startMoxy } from '../src/app.js'
import type { Limit } from '../src/contracts/api.js'
import type { Adapter, AdapterSession, EngineAdapters, SessionOptions, TurnResult } from '../src/engines/adapters/adapter.js'
import { inboxPart } from '../src/orchestrator/inbox.js'
import { userMessage } from '../src/orchestrator/store.js'
import { KeepAwake } from '../src/platform/keep-awake.js'
import { freePort } from '../src/shared/ports.js'
import { TaskStore } from '../src/tasks/store.js'
import { WorkerStore } from '../src/workers/store.js'
import type { NewWorker } from '../src/workers/store.js'

const PREVIEW_PORT = 18799
const LOGIN = 'preview@example.com'
const REPLY_DELAY_MS = 4000

class PreviewAdapter implements Adapter, EngineAdapters {
  delayMs = 0
  seedReplies =
    process.env.MOXY_PREVIEW_SCREENSHOTS === '1'
      ? [
          "I've recorded it as a task and started a Claude Opus worker on airport-sim at high effort. I'll review its diff and let you know when it's ready to try.",
          "Yes. It's merged at 4f2a9c1. Refresh localhost:5173/settings and set Appearance to Dark. The setting is saved in localStorage, and the existing CSS variables handle the colours.",
        ]
      : []

  forEngine(): Adapter {
    return this
  }

  async newSession(options: SessionOptions): Promise<AdapterSession> {
    return this.session(options, false)
  }

  async loadSession(_nativeSessionId: string, options: SessionOptions): Promise<AdapterSession> {
    return this.session(options, true)
  }

  async latestStep() {
    return { text: 'Run the pager tests', at: new Date().toISOString() }
  }

  async reconcileSessions(): Promise<string[]> {
    return []
  }

  async stop(): Promise<void> {}

  private session(options: SessionOptions, loaded: boolean): AdapterSession {
    let cancelTurn: (() => void) | null = null
    return {
      id: 'preview',
      loaded,
      prompt: text => {
        const message = inboxPart(text)
        return new Promise<TurnResult>(resolve => {
          const finish = (output: string, error: string | null = null, stopReason: TurnResult['stopReason'] = 'end_turn') => {
            cancelTurn = null
            resolve({ stopReason, output, error, nativeSessionId: 'preview' })
          }
          const timer = setTimeout(() => {
            if (options.engine === 'claude' && /\bfail\b/i.test(message)) finish('', 'Claude usage limit reached; it resets at 16:00')
            else finish(this.seedReplies.shift() ?? previewReply(message))
          }, this.delayMs)
          cancelTurn = () => {
            clearTimeout(timer)
            finish('', 'Stopped', 'cancelled')
          }
        })
      },
      cancel: async () => {
        cancelTurn?.()
      },
      latestStep: () => this.latestStep(),
      close: async () => {},
    }
  }
}

function previewReply(message: string): string {
  const quoted = message.split('\n')[0] ?? ''
  return `Got it: “${quoted}”\n\nThis is the local preview, so no model ran. I would:\n\n- record it as a task\n- start a worker on it\n- tell you when it is ready to try`
}

const home = await mkdtemp(join(tmpdir(), 'moxy-web-preview-'))
const staticDir = join(home, 'static')
await cp(fileURLToPath(new URL('../web/dist', import.meta.url)), staticDir, { recursive: true })
await publishPreview(fileURLToPath(new URL('../web/preview-dist', import.meta.url)), staticDir)
const previewAdapter = new PreviewAdapter()
let claudeReads = 0
const sampleLimits = (usedPercent: number, stale = false): Limit[] => [
  { name: '5h', usedPercent, resetsAt: new Date(Date.now() + 3_600_000).toISOString(), stale, observedAt: new Date().toISOString() },
  {
    name: 'week',
    usedPercent: 72,
    resetsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    stale,
    observedAt: new Date().toISOString(),
  },
]
const moxy = await startMoxy({
  staticDir,
  home,
  mcpPort: await freePort(),
  webPort: await freePort(),
  adapters: previewAdapter,
  orchestratorAvailable: () => true,
  keepAwake: new KeepAwake({ command: null }),
  pushSender: async () => ({ ok: true }),
  limitReaders: {
    claude: async () => sampleLimits(++claudeReads === 1 ? 35 : 42, true),
    codex: async () => sampleLimits(22),
    agy: async () => {
      throw new Error('Antigravity limits temporarily unavailable')
    },
  },
  models: {
    get: async engine => ({
      engine,
      models: [
        { id: 'preview-opus', label: 'Claude Opus preview', efforts: ['medium', 'high'], isDefault: true },
        { id: 'preview-sonnet', label: 'Claude Sonnet preview', efforts: ['low', 'high'], isDefault: false },
      ],
      error: null,
    }),
  },
  workspace: home,
  tailscaleOwner: async () => LOGIN,
  log: () => {},
})

await moxy.limits.refresh(['claude', 'codex', 'agy'])

const tasks = new TaskStore(moxy.database)
const workers = new WorkerStore(moxy.database)
const repoRoot = join(home, 'airport-sim')

function worker(id: string, fields: Partial<NewWorker> & Pick<NewWorker, 'title' | 'engine'>, input: string) {
  return workers.create({ id, taskId: null, model: null, effort: null, folder: repoRoot, cwd: repoRoot, repo: null, ...fields }, input)
}

function finish(id: string, status: 'completed' | 'failed' | 'cancelled', ending: { output?: string | null; error?: string | null }) {
  workers.endTurn({ workerId: id, number: 1 }, { status, output: ending.output ?? null, error: ending.error ?? null })
}

tasks.create({
  id: 'dark-mode',
  title: 'Dark mode toggle in settings',
  repoRoot,
  plan: 'Add an Appearance setting (System, Light, Dark), saved in localStorage, that sets a class on the html element.',
  testing: 'npm run dev, then localhost:5173. Smoke test: npm run e2e -- settings.',
})
tasks.update('dark-mode', { notes: 'Reuse the existing CSS variables; no theme library.' })
worker(
  'codex-dark-mode',
  { title: 'Dark mode toggle', engine: 'codex', model: 'gpt-5.5', effort: 'high', taskId: 'dark-mode' },
  'Add an Appearance setting with System, Light and Dark under Settings.',
)
finish('codex-dark-mode', 'completed', {
  output: 'Added an Appearance section to Settings. The choice is saved in localStorage. `npm test` passes.',
})
tasks.update('dark-mode', {
  status: 'completed',
  revision: '4f2a9c1e',
  howToTry: 'Refresh `localhost:5173/settings`, then set Appearance to Dark.',
  clearSuperseded: true,
})

tasks.create({
  id: 'pagination',
  title: 'Departures board pagination',
  repoRoot,
  plan: '20 rows a page; the page number lives in the URL (`?page=2`); keyboard navigation keeps working.',
  testing: 'npm test, then localhost:5173/departures?page=2.',
})
worker(
  'codex-pagination',
  { title: 'Pagination URL state', engine: 'codex', taskId: 'pagination' },
  'Keep the departures page number in the URL as ?page=N.',
)
finish('codex-pagination', 'failed', {
  error: 'tsc: Type "string | null" is not assignable to type "number" (src/board/pager.ts:41)',
})
worker(
  'claude-pagination',
  { title: 'Departures board pagination', engine: 'claude', model: 'opus', effort: 'high', taskId: 'pagination' },
  'Add pagination to the departures board: 20 rows a page, the page in the URL, and keep keyboard navigation working.',
)

tasks.create({
  id: 'vite',
  title: 'Upgrade Vite to 8',
  repoRoot,
  plan: 'Upgrade Vite and its plugins; keep the dev server port.',
  testing: 'npm run build && npm test',
})
worker('codex-vite', { title: 'Upgrade Vite', engine: 'codex', taskId: 'vite' }, 'Upgrade Vite and its plugins.')
finish('codex-vite', 'completed', { output: 'Upgraded Vite and both plugins. The build and tests pass.' })
worker(
  'agy-vite-review',
  { title: 'Review the Vite upgrade', engine: 'agy', model: 'claude-sonnet-5-5', effort: 'high', taskId: 'vite' },
  'Review the Vite upgrade for breaking plugin changes.',
)
finish('agy-vite-review', 'completed', { output: 'No breaking plugin changes found.' })

worker(
  'agy-cold-start',
  { title: 'Profile cold start', engine: 'agy', model: 'gemini-3-flash', effort: 'low' },
  'Profile the app cold start and list the three slowest steps.',
)
finish('agy-cold-start', 'cancelled', { error: 'Moxy restarted during this turn' })

for (const [index, text] of [
  'The departures board needs pagination: 20 rows a page, and keep the page in the URL.',
  'Is the dark mode toggle ready?',
].entries()) {
  moxy.conversation.receive(userMessage(text, `seed-${index}`))
  moxy.loop.wake()
  await moxy.loop.idle()
}
previewAdapter.delayMs = REPLY_DELAY_MS

const proxy = createServer((incoming, outgoing) => {
  const upstream = request(
    {
      host: '127.0.0.1',
      port: moxy.webPort,
      path: incoming.url,
      method: incoming.method,
      headers: { ...incoming.headers, 'tailscale-user-login': LOGIN },
    },
    response => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers)
      response.pipe(outgoing)
    },
  )
  upstream.on('error', () => {
    if (!outgoing.headersSent) outgoing.writeHead(502)
    outgoing.end('Preview server unavailable')
  })
  incoming.pipe(upstream)
})
await new Promise<void>((resolve, reject) => {
  proxy.once('error', reject)
  proxy.listen(PREVIEW_PORT, '127.0.0.1', resolve)
})
console.log(`Moxy preview on http://localhost:${PREVIEW_PORT} with fake data; no model runs. Say "fail" to see a failed turn.`)

let closing = false
async function close() {
  if (closing) return
  closing = true
  proxy.closeAllConnections()
  await new Promise<void>(resolve => proxy.close(() => resolve()))
  await moxy.stop()
  await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  process.exit(0)
}
process.once('SIGINT', () => void close())
process.once('SIGTERM', () => void close())
