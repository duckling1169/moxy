import { cleanProgress } from './progress.js'

const SILENT = '[[silent]]'

export function isSilent(output: string | null | undefined) {
  return cleanProgress(output ?? '').trim() === SILENT
}

export function mayBecomeSilent(output: string | null | undefined) {
  const text = cleanProgress(output ?? '').trim()
  return text !== '' && SILENT.startsWith(text)
}
