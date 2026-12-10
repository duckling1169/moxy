import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import type { Engine } from '../contracts/engines.js'
import { errorText } from '../shared/errors.js'
import { claudeLogUsage } from './claude-log.js'
import { codexLogUsage } from './codex-log.js'
import type { TurnWindow } from './json-lines.js'
import type { LogUsage } from './sum.js'

export type SessionLogRequest = { engine: Engine; nativeSessionId: string; cwd: string; window: TurnWindow; home?: string }

const newestFirst = (names: string[]): string[] => names.sort().reverse()

async function names(path: string): Promise<string[]> {
  return newestFirst(await readdir(path).catch(() => []))
}

async function dayFolders(root: string): Promise<string[]> {
  const folders: string[] = []
  for (const year of await names(root)) {
    for (const month of await names(join(root, year))) {
      for (const day of await names(join(root, year, month))) folders.push(join(root, year, month, day))
    }
  }
  return folders
}

async function codexRollout(root: string, nativeSessionId: string): Promise<string | null> {
  for (const folder of await dayFolders(root)) {
    const file = (await names(folder)).find(name => name.endsWith(`-${nativeSessionId}.jsonl`))
    if (file) return join(folder, file)
  }
  return null
}

function claudeProjectFolder(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-')
}

// Read-only: Moxy never writes to the engines' own session logs.
export async function sessionLogUsage(request: SessionLogRequest): Promise<{ usage: LogUsage | null; warning: string | null }> {
  const home = request.home ?? homedir()
  try {
    if (request.engine === 'claude') {
      const path = join(home, '.claude', 'projects', claudeProjectFolder(request.cwd), `${request.nativeSessionId}.jsonl`)
      return { usage: claudeLogUsage(await readFile(path, 'utf8'), request.window), warning: null }
    }
    if (request.engine === 'codex') {
      const path = await codexRollout(join(home, '.codex', 'sessions'), request.nativeSessionId)
      if (!path) throw new Error('no Codex session log was found for this session')
      return { usage: codexLogUsage(await readFile(path, 'utf8'), request.window), warning: null }
    }
    return { usage: null, warning: null }
  } catch (error) {
    return { usage: null, warning: `token usage unavailable: ${errorText(error)}` }
  }
}
