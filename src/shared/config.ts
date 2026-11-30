import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

import { LimitsRefreshMinutes } from '../contracts/settings.js'
import { isMissing, writeFileAtomic } from './files.js'

export type MoxyConfig = { allowedLogins: string[]; limitsRefreshMinutes: number; repoFolders: string[] }

const DEFAULT_LIMITS_REFRESH_MINUTES = 5

export async function loadConfig(path: string, owner: () => Promise<string | null>): Promise<MoxyConfig> {
  const raw = await readConfigFile(path)
  const logins = raw.allowedLogins === undefined ? [] : raw.allowedLogins
  if (!Array.isArray(logins) || !logins.every(login => typeof login === 'string')) {
    throw new Error(`${path}: allowedLogins must be a list of Tailscale logins`)
  }
  const minutes = LimitsRefreshMinutes.safeParse(raw.limitsRefreshMinutes ?? DEFAULT_LIMITS_REFRESH_MINUTES)
  if (!minutes.success) {
    throw new Error(`${path}: limitsRefreshMinutes must be 0 (off) or whole minutes from 1 to 1440`)
  }
  const repoFolders = configuredRepoFolders(raw, path)
  const allowedLogins = logins.map(login => login.trim()).filter(Boolean)
  if (raw.allowedLogins === undefined) {
    const login = await owner()
    if (login) {
      allowedLogins.push(login)
      await writeFileAtomic(path, `${JSON.stringify({ ...raw, allowedLogins }, null, 2)}\n`)
    }
  }
  return { allowedLogins, limitsRefreshMinutes: minutes.data, repoFolders }
}

export function configuredRepoFolders(raw: Record<string, unknown>, path: string): string[] {
  const folders = raw.repoFolders ?? []
  if (!Array.isArray(folders) || !folders.every((folder): folder is string => typeof folder === 'string' && isAbsolute(folder))) {
    throw new Error(`${path}: repoFolders must be a list of absolute folder paths`)
  }
  return folders
}

export async function readConfigFile(path: string): Promise<Record<string, unknown>> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (isMissing(error)) return {}
    throw error
  }
  const parsed: unknown = JSON.parse(text)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`${path} must hold a JSON object`)
  return parsed as Record<string, unknown>
}
