// Read-only: one line per recent Claude Code session with request count, context size and cache use.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const root = join(homedir(), '.claude', 'projects')
const projects = existsSync(root) ? readdirSync(root).map(d => join(root, d)) : []
const dirs = process.argv[2] ? [process.argv[2]] : projects.filter(d => statSync(d).isDirectory())
const limit = Number(process.argv[3] ?? 8)
const files = dirs
  .flatMap(dir =>
    readdirSync(dir)
      .filter(f => f.endsWith('.jsonl'))
      .map(f => join(dir, f)),
  )
  .map(p => ({ p, t: statSync(p).mtimeMs }))
  .sort((a, b) => b.t - a.t)
  .slice(0, limit)

const k = n => Math.round(n / 1000) + 'k'
const ctx = u => (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
const all = { req: 0, fresh: 0, write: 0, read: 0, out: 0 }
for (const { p } of files) {
  const seen = new Map()
  let userTurns = 0
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line) continue
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (e.type === 'user' && typeof e.message?.content === 'string') userTurns++
    const u = e.message?.usage
    if (e.type !== 'assistant' || !u || !e.message.id) continue
    seen.set(e.message.id, u)
  }
  const reqs = [...seen.values()]
  if (!reqs.length) continue
  const s = { fresh: 0, write: 0, read: 0, out: 0 }
  for (const u of reqs) {
    s.fresh += u.input_tokens ?? 0
    s.write += u.cache_creation_input_tokens ?? 0
    s.read += u.cache_read_input_tokens ?? 0
    s.out += u.output_tokens ?? 0
  }
  console.log(
    `${basename(dirname(p))} ${basename(p, '.jsonl').slice(0, 8)} userMsgs=${userTurns} requests=${reqs.length} firstCtx=${k(ctx(reqs[0]))} lastCtx=${k(ctx(reqs.at(-1)))} fresh=${k(s.fresh)} cacheWrite=${k(s.write)} cacheRead=${k(s.read)} out=${k(s.out)}`,
  )
  all.req += reqs.length
  for (const key of ['fresh', 'write', 'read', 'out']) all[key] += s[key]
}
console.log(`TOTAL requests=${all.req} fresh=${k(all.fresh)} cacheWrite=${k(all.write)} cacheRead=${k(all.read)} out=${k(all.out)}`)
