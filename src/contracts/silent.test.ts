import { expect, it } from 'vitest'
import { cleanProgress } from './progress.js'
import { isSilent, mayBecomeSilent } from './silent.js'

it.each(['[[silent]]', '  [[silent]]\n', '[[silent]]\n[[suggest: check on it]]'])('detects a silent reply: %j', output => {
  expect(isSilent(output)).toBe(true)
})

it.each([null, undefined, '', 'Done. [[silent]]', '[[silent]]\nDone.', '```\n[[silent]]\n```'])(
  'does not hide other replies: %j',
  output => {
    expect(isSilent(output)).toBe(false)
  },
)

it('recognises a silent reply that is still streaming', () => {
  expect(mayBecomeSilent('[[sil')).toBe(true)
  expect(mayBecomeSilent('[[silent]]')).toBe(true)
  expect(mayBecomeSilent('')).toBe(false)
  expect(mayBecomeSilent('Working on it')).toBe(false)
})

it('strips a legacy collapse marker from the start of a message', () => {
  expect(cleanProgress('[[collapse: Started]]\nWorker is running.')).toBe('Worker is running.')
  expect(cleanProgress('[[collapse: Started]]Worker is running.')).toBe('Worker is running.')
})

it('keeps a collapse example that is not at the start or is fenced', () => {
  const text = 'Example\n```\n[[collapse: example]]\n```'
  expect(cleanProgress(text)).toBe(text)
})
