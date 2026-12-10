// Read-only: per-call token usage from Codex rollout logs; Moxy's own sessions listed one per line, totals grouped by folder.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const root = process.argv[2] ?? join(homedir(), '.codex', 'sessions')
const limit = Number(process.argv[3] ?? 12)
const walk = d =>
  readdirSync(d).flatMap(n => {
    const p = join(d, n)
    if (statSync(p).isDirectory()) return walk(p)
    return p.endsWith('.jsonl') ? [p] : []
  })
const files = existsSync(root)
  ? walk(root)
      .map(p => ({ p, t: statSync(p).mtimeMs }))
      .sort((a, b) => b.t - a.t)
  : []

const k = n => Math.round(n / 1000) + 'k'
const pct = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0)
const groups = {}
let shown = 0
for (const { p } of files) {
  let cwd = '?'
  const calls = []
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line) continue
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (e.type === 'session_meta') cwd = e.payload?.cwd ?? cwd
    const u = e.payload?.type === 'token_count' ? e.payload.info?.last_token_usage : null
    if (u) calls.push(u)
  }
  if (!calls.length) continue
  const s = { calls: calls.length, input: 0, cached: 0, out: 0 }
  for (const u of calls) {
    s.input += u.input_tokens
    s.cached += u.cached_input_tokens
    s.out += u.output_tokens
  }
  const isMoxy = /\.moxy[\\/]workspace$/i.test(cwd)
  if (isMoxy && shown < limit) {
    shown++
    const id = basename(p, '.jsonl').slice(-36, -28)
    console.log(
      `${id} calls=${s.calls} firstCtx=${k(calls[0].input_tokens)} lastCtx=${k(calls.at(-1).input_tokens)} input=${k(s.input)} cached=${k(s.cached)} (${pct(s.cached, s.input)}%) out=${k(s.out)}`,
    )
  }
  const key = cwd.replace(/^.*[\\/]([^\\/]+-worktrees)[\\/][^\\/]+$/i, '$1/*')
  const g = (groups[key] ??= { sessions: 0, calls: 0, input: 0, cached: 0, out: 0, firstCtx: [] })
  g.sessions++
  g.calls += s.calls
  g.input += s.input
  g.cached += s.cached
  g.out += s.out
  g.firstCtx.push(calls[0].input_tokens)
}
for (const [key, g] of Object.entries(groups).sort((a, b) => b[1].input - a[1].input)) {
  const med = g.firstCtx.sort((a, b) => a - b)[Math.floor(g.firstCtx.length / 2)]
  console.log(
    `${key}: sessions=${g.sessions} calls=${g.calls} medianFirstCtx=${k(med)} input=${k(g.input)} cached=${k(g.cached)} (${pct(g.cached, g.input)}%) out=${k(g.out)}`,
  )
}
