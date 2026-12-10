const AUTH_ERROR = /\b(?:401|403|unauthori[sz]ed|unauthenticated|forbidden|not (?:signed|logged) in|(?:sign|log)[ -]?in)\b/i
const OUTAGE_ERROR =
  /\b(?:408|425|429|50[0-4]|timed? out|timeout|service unavailable|bad gateway|gateway time-?out|econn(?:reset|refused)|etimedout|enotfound|eai_again|socket hang up|fetch failed|network)\b/i

export function isTransientUsageError(error: string | null): boolean {
  return error !== null && !AUTH_ERROR.test(error) && OUTAGE_ERROR.test(error)
}
