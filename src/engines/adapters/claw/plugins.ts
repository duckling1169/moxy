import { exec as defaultExec, execOk } from '../../../shared/exec.js'
import type { Exec } from '../../../shared/exec.js'

const LIST_TIMEOUT_MS = 30_000

async function listPluginsOff(run: Exec): Promise<string | undefined> {
  try {
    const listed = JSON.parse(await execOk(run, ['claude', 'plugin', 'list', '--json'], LIST_TIMEOUT_MS)) as { id?: unknown }[] | null
    const ids = (listed ?? []).flatMap(entry => (typeof entry.id === 'string' ? [entry.id] : []))
    return ids.length ? JSON.stringify({ enabledPlugins: Object.fromEntries(ids.map(id => [id, false])) }) : undefined
  } catch {
    return undefined
  }
}

export function pluginsOffSettings(run: Exec = defaultExec): () => Promise<string | undefined> {
  let cached: Promise<string | undefined> | null = null
  return () => (cached ??= listPluginsOff(run))
}
