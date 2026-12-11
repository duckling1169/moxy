import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { publishPreview } from './preview-artifacts.js'
import { seedPreviewLearn } from './preview-learn-seed.js'
import { createPreviewProxy } from './preview-proxy.js'

import { startMoxy } from '../src/app.js'
import type { Limit } from '../src/contracts/api.js'
import { LEARN_AREAS } from '../src/contracts/learn.js'
import type { LearnObjective, LearnTopic } from '../src/contracts/learn.js'
import type { Adapter, AdapterSession, EngineAdapters, McpEndpoint, SessionOptions, TurnResult } from '../src/engines/adapters/adapter.js'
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

const objectivesFor = (title: string) => [
  { label: `Explain ${title} core concepts`, passBar: `Describes the main model and invariants of ${title} in own words.` },
  { label: `Apply ${title} to a small example`, passBar: `Traces an example and predicts the outcome accurately.` },
  { label: `Diagnose common ${title} pitfalls`, passBar: `Identifies the root cause of a typical mistake and fixes it.` },
]

async function callMcp<T>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const reply = await client.callTool({ name, arguments: args })
  const text = (reply.content as { text: string }[])[0]?.text ?? '{}'
  if (reply.isError) throw new Error(text)
  return JSON.parse(text) as T
}

function areaForTitle(title: string) {
  let id = 'computing-information'
  if (/math|algebra|calculus|vaccine|biology|physics|quantum/i.test(title)) id = 'science'
  else if (/history|geography/i.test(title)) id = 'history-geography'
  return LEARN_AREAS.find(area => area.id === id) ?? LEARN_AREAS[0]
}

async function runLearnPreviewTurn(mcp: McpEndpoint, message: string): Promise<string> {
  const client = new Client({ name: 'moxy-preview-tutor', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL(mcp.url), {
    requestInit: { headers: { Authorization: `Bearer ${mcp.token}` } },
  })
  await client.connect(transport)
  try {
    if (mcp.url.endsWith('/home')) {
      const title = /(?:learn|study|explore|understand)\s+(.+?)[.!?]*$/i.exec(message)?.[1]?.trim().slice(0, 80)
      if (!title) return "What topic would you like to learn? Try 'I want to learn Rust'."
      const area = areaForTitle(title)
      const prereq = await callMcp<{ topic: LearnTopic }>(client, 'topic_create', {
        title: `${title} Foundations`,
        parents: [area.id],
        tags: ['fundamentals'],
      })
      await callMcp(client, 'objective_set', { topicId: prereq.topic.id, objectives: objectivesFor(prereq.topic.title) })
      const created = await callMcp<{ topic: LearnTopic }>(client, 'topic_create', {
        title,
        parents: [area.id],
        prerequisites: [prereq.topic.id],
        tags: ['core'],
      })
      await callMcp(client, 'objective_set', { topicId: created.topic.id, objectives: objectivesFor(created.topic.title) })
      return `Added ${created.topic.title} under ${area.title}, with prerequisite ${prereq.topic.title}. Open ${created.topic.title} on the map to begin.`
    }
    const detail = await callMcp<{ topic: LearnTopic; objectives: LearnObjective[] }>(client, 'topic_get', {})
    if (detail.topic.subtopics.length === 0) {
      const target = detail.objectives.find(item => item.state !== 'proficient') ?? detail.objectives[0]
      if (target) {
        const state = target.state === 'untested' ? 'limited' : 'proficient'
        await callMcp(client, 'objective_update', {
          objectiveId: target.id,
          state,
          quote: message.trim(),
          rationale: 'Explained accurately in chat.',
        })
      }
    }
    return `Nice work on ${detail.topic.title}. What would you predict in a follow-up example?`
  } finally {
    await client.close()
  }
}

class PreviewAdapter implements Adapter, EngineAdapters {
  delayMs = 0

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
      prompt: (text, onUpdate) => {
        const message = inboxPart(text)
        const isLearn = Boolean(options.mcp?.url.includes('/mcp/learn'))
        const waitMs = isLearn && !/\bslow\b/i.test(message) ? 40 : this.delayMs
        return new Promise<TurnResult>(resolve => {
          const finish = (output: string, error: string | null = null, stopReason: TurnResult['stopReason'] = 'end_turn') => {
            cancelTurn = null
            resolve({ stopReason, output, error, nativeSessionId: 'preview' })
          }
          const streamTimer = /\bstream ordering\b/i.test(message)
            ? setTimeout(() => onUpdate?.({ kind: 'text', text: `Preview streamed response: ${message}` }), waitMs / 2)
            : null
          const timer = setTimeout(() => {
            if (options.engine === 'claude' && /\bbreak\b/i.test(message)) {
              finish('', 'Claude stopped unexpectedly')
              return
            }
            if (options.engine === 'claude' && /\bfail\b/i.test(message)) {
              finish('', 'Claude usage limit reached; it resets at 16:00')
              return
            }
            if (isLearn && options.mcp) {
              void runLearnPreviewTurn(options.mcp, message).then(
                reply => finish(reply),
                (error: unknown) => finish('', error instanceof Error ? error.message : String(error)),
              )
              return
            }
            finish(streamTimer ? `Preview streamed response: ${message}` : previewReply(message))
          }, waitMs)
          cancelTurn = () => {
            clearTimeout(timer)
            if (streamTimer) clearTimeout(streamTimer)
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
const sampleLimits = (usedPercent: number, stale = false): Limit[] => {
  const observedAt = new Date().toISOString()
  return [
    { name: '5h', usedPercent, resetsAt: new Date(Date.now() + 3_600_000).toISOString(), stale, observedAt },
    { name: 'week', usedPercent: 72, resetsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), stale, observedAt },
  ]
}
const previewProxy = createPreviewProxy(LOGIN)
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
  testOrPreviewTailscalePeerLookup: previewProxy.lookup,
  log: () => {},
})

await moxy.limits.refresh(['claude', 'codex', 'agy'])

const tasks = new TaskStore(moxy.database)
const workers = new WorkerStore(moxy.database)
seedPreviewLearn(moxy.database)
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
  'Add Dark.',
)
finish('codex-dark-mode', 'completed', { output: 'Added an Appearance section to Settings. `npm test` passes.' })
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
worker('codex-pagination', { title: 'Pagination URL state', engine: 'codex', taskId: 'pagination' }, 'Keep page number in URL.')
finish('codex-pagination', 'failed', { error: 'tsc: Type "string | null" is not assignable to type "number" (src/board/pager.ts:41)' })
worker(
  'claude-pagination',
  { title: 'Departures board pagination', engine: 'claude', model: 'preview-opus', effort: 'high', taskId: 'pagination' },
  'Add pagination to the departures board.',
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
worker('agy-cold-start', { title: 'Profile cold start', engine: 'agy', model: 'gemini-3-flash', effort: 'low' }, 'Profile cold start.')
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

const proxy = previewProxy.server(moxy.webPort)
await new Promise<void>((resolve, reject) => {
  proxy.once('error', reject)
  proxy.listen(PREVIEW_PORT, '127.0.0.1', resolve)
})
console.log(
  `Moxy preview on http://localhost:${PREVIEW_PORT} with fake data; no model runs. Say "break" to see a failed turn and "fail" to see a usage limit switch engines.`,
)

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
