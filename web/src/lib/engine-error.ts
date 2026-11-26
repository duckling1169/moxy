import { engineName } from '@/components/engine-icon'

const SIGN_IN_ERROR =
  /\b(?:HTTP 401|unauthorized|unauthenticated|not authenticated|not (?:signed|logged) in|(?:authentication|(?:sign[ -]?in|log[ -]?in)) (?:is )?required|(?:sign|log) in first|please (?:sign|log) in)\b/i

export function engineError(engine: string, message: string): string {
  if (!SIGN_IN_ERROR.test(message)) return message
  return `Sign in to ${engineName(engine)} on the computer running Moxy, then try again.`
}
