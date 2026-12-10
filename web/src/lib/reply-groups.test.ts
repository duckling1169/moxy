import { expect, it } from 'vitest'
import type { Message } from '@contracts/api'
import { groupReplies } from './reply-groups'

it('keeps the latest reply visible as a run grows and starts over after a user message', () => {
  const user: Message = { role: 'user', inboxId: 1, source: 'web', text: 'Review', at: '', orchestratorTurnId: 1 }
  const reply = (id: number): Extract<Message, { role: 'orchestrator' }> => ({
    role: 'orchestrator',
    turn: {
      id,
      engine: 'codex',
      model: null,
      effort: null,
      startedAt: '',
      endedAt: '',
      status: 'completed',
      error: null,
      recovery: null,
      retried: false,
      output: String(id),
    },
  })
  const a = reply(1),
    b = reply(2),
    c = reply(3)
  expect(groupReplies([user, a])).toEqual([user, a])
  expect(groupReplies([user, a, b])).toEqual([user, { role: 'updates', turns: [a.turn] }, b])
  expect(groupReplies([user, a, b, c, user, a])).toEqual([user, { role: 'updates', turns: [a.turn, b.turn] }, c, user, a])
})
