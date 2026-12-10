import { describe, expect, it } from 'vitest'

import type { SessionOptions, SessionUpdate, TurnResult } from '../adapter.js'
import { AcpAdapter } from './adapter.js'
import { fakeAcpAgent } from './fake-agent.js'
import type { FakeAcpOptions } from './fake-agent.js'

async function run(options: FakeAcpOptions, structuredReply = true): Promise<{ turn: TurnResult; texts: string[] }> {
  const fake = fakeAcpAgent(options)
  const adapter = new AcpAdapter({ spawn: fake.spawn, stopGraceMs: 50, commandFor: () => ({ command: 'engine', args: ['acp'] }) })
  const session = await adapter.newSession({
    engine: 'codex',
    cwd: '/work',
    systemPrompt: '',
    timeoutMs: 60_000,
    structuredReply,
  } satisfies SessionOptions)
  const texts: string[] = []
  const turn = await session.prompt('Go', (update: SessionUpdate) => {
    if (update.kind === 'text') texts.push(update.text)
  })
  await session.close()
  return { turn, texts }
}

describe('ACP message phases', () => {
  it('moves commentary into progress and keeps one final answer, merging chunks by message id', async () => {
    const { turn, texts } = await run({
      chunks: [
        { text: 'Checking ', messageId: 'a', phase: 'commentary' },
        { text: 'the files.', messageId: 'a', phase: 'commentary' },
        { text: 'Running tests.', messageId: 'b', phase: 'commentary' },
        { text: 'All ', messageId: 'c', phase: 'final_answer' },
        { text: 'done.', messageId: 'c', phase: 'final_answer' },
      ],
    })
    expect(turn).toMatchObject({ output: 'All done.', progress: ['Checking the files.', 'Running tests.'], error: null })
    expect(texts.join('')).toBe('Checking the files.\n\nRunning tests.\n\nAll done.')
  })

  it('keeps messages without a phase or with an unknown phase in the output', async () => {
    const { turn } = await run({
      chunks: [
        { text: 'Looking.', messageId: 'a', phase: 'commentary' },
        { text: 'Odd.', messageId: 'b', phase: 'mystery' },
        { text: 'Plain.', messageId: 'c' },
        { text: 'Answer.', messageId: 'd', phase: 'final_answer' },
      ],
    })
    expect(turn).toMatchObject({ output: 'Odd.\n\nPlain.\n\nAnswer.', progress: ['Looking.'] })
  })

  it.each([
    ['a single final answer', [{ text: 'Only reply.', messageId: 'a', phase: 'final_answer' }]],
    ['no phase at all', [{ text: 'First.' }, { text: ' Second.' }]],
    ['malformed phase metadata', [{ text: 'Reply.', messageId: 'a', phase: { nested: true } }]],
  ])('leaves %s untouched', async (_name, chunks) => {
    const { turn } = await run({ chunks })
    expect(turn.progress).toBeUndefined()
    expect(turn.output).toBe(chunks.map(chunk => chunk.text).join(''))
  })

  it('keeps commentary-only replies as output', async () => {
    const { turn } = await run({
      chunks: [
        { text: 'Working.', messageId: 'a', phase: 'commentary' },
        { text: 'Still working.', messageId: 'b', phase: 'commentary' },
      ],
    })
    expect(turn).toMatchObject({ output: 'Working.\n\nStill working.' })
    expect(turn.progress).toBeUndefined()
  })

  it('continues a sentence across a tool update', async () => {
    const { turn, texts } = await run({ chunks: [{ text: 'It ' }, { text: 'Read file', tool: true }, { text: 'works.' }] })
    expect(turn.output).toBe('It works.')
    expect(texts.join('')).toBe(turn.output)
  })

  it('separates messages around tool calls', async () => {
    const { turn } = await run({
      chunks: [
        { text: 'Reading.', phase: 'commentary' },
        { text: 'Read file', tool: true },
        { text: 'Summary.', phase: 'final_answer' },
      ],
    })
    expect(turn).toMatchObject({ output: 'Summary.', progress: ['Reading.'] })
  })

  it('keeps the whole text when the turn fails so a usage limit stays visible', async () => {
    const { turn } = await run({
      chunks: [
        { text: 'Working.', messageId: 'a', phase: 'commentary' },
        { text: 'You hit your usage limit.', messageId: 'b', phase: 'final_answer' },
      ],
      meta: { jetbrains: { air: { version: 1, sessionFailure: { severity: 'error', title: 'Usage limit reached' } } } },
    })
    expect(turn).toMatchObject({ error: 'Usage limit reached', output: 'Working.\n\nYou hit your usage limit.' })
    expect(turn.progress).toBeUndefined()
  })

  it('keeps the whole text when the turn is cancelled', async () => {
    const { turn } = await run({
      chunks: [
        { text: 'Working.', messageId: 'a', phase: 'commentary' },
        { text: 'Partial.', messageId: 'b', phase: 'final_answer' },
      ],
      stopReason: 'cancelled',
    })
    expect(turn).toMatchObject({ stopReason: 'cancelled', output: 'Working.\n\nPartial.' })
    expect(turn.progress).toBeUndefined()
  })

  it('does not split when the caller did not ask for a structured reply', async () => {
    const { turn } = await run(
      {
        chunks: [
          { text: 'Working.', messageId: 'a', phase: 'commentary' },
          { text: 'Done.', messageId: 'b', phase: 'final_answer' },
        ],
      },
      false,
    )
    expect(turn).toMatchObject({ output: 'Working.\n\nDone.' })
    expect(turn.progress).toBeUndefined()
  })
})
