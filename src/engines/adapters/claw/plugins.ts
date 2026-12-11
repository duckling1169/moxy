import { exec as defaultExec, execOk } from '../../../shared/exec.js'
import type { Exec } from '../../../shared/exec.js'

const LIST_TIMEOUT_MS = 30_000

async function listPluginIds(run: Exec): Promise<string[]> {
  try {
    const listed = JSON.parse(await execOk(run, ['claude', 'plugin', 'list', '--json'], LIST_TIMEOUT_MS)) as { id?: unknown }[] | null
    return (listed ?? []).flatMap(entry => (typeof entry.id === 'string' ? [entry.id] : []))
  } catch {
    return []
  }
}

async function buildSettings(run: Exec): Promise<string> {
  const ids = await listPluginIds(run)
  return JSON.stringify({
    autoMemoryEnabled: false,
    ...(ids.length ? { enabledPlugins: Object.fromEntries(ids.map(id => [id, false])) } : {}),
  })
}

export function claudeSettings(run: Exec = defaultExec): () => Promise<string> {
  let cached: Promise<string> | null = null
  return () => (cached ??= buildSettings(run))
}
