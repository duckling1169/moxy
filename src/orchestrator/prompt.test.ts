import { describe, expect, it } from 'vitest'

import { ORCHESTRATOR_PROMPT } from './prompt.js'

describe('orchestrator prompt', () => {
  it('is the same for every engine and names no machine, repository or skill list', () => {
    expect(ORCHESTRATOR_PROMPT).toMatch(/^You are Moxy: the orchestrator the user talks to/)
    expect(ORCHESTRATOR_PROMPT).not.toContain('You run on')
    expect(ORCHESTRATOR_PROMPT).not.toContain('Known repositories')
  })

  it('sends the orchestrator to skill_list, preferences, notes and history', () => {
    for (const text of [
      'skill_list',
      'preference_search',
      'preference_update',
      'notes',
      'history_search',
      'history_read',
      'follow_up_create',
    ])
      expect(ORCHESTRATOR_PROMPT).toContain(text)
  })

  it('keeps the reply markers and the plain-command rule', () => {
    for (const text of ['[[details]]', '[[/details]]', '[[suggest: ...]]', 'one plain, literal command'])
      expect(ORCHESTRATOR_PROMPT).toContain(text)
    expect(ORCHESTRATOR_PROMPT).not.toContain('collapse')
  })

  it('lets Moxy stay silent on inbox messages and post a plain line after a quiet stretch', () => {
    expect(ORCHESTRATOR_PROMPT).toContain(
      "- When an inbox message (a worker turn, a follow-up, a merge) leaves nothing for the user (no result, decision or problem), act on it and reply with only `[[silent]]`. The reply stays in history but isn't shown. Never go silent on the user's own message.",
    )
    expect(ORCHESTRATOR_PROMPT).toContain(
      "- When you're told the user hasn't heard from you in a while, post one plain line saying what you're doing.",
    )
  })
})
