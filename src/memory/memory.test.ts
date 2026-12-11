import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { Memory } from './memory.js'

describe('Memory', () => {
  it('keeps standing instructions across restart', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    let database = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => database.close())
    expect(new Memory(database).read()).toMatchObject({ instructions: '' })
    new Memory(database).update('Ask before pushing')
    database.close()
    database = Database.open(path, MOXY_SCHEMA)
    expect(new Memory(database).read()).toMatchObject({ instructions: 'Ask before pushing' })
  })

  it('bounds instructions before writing and supports clearing them', async () => {
    const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
    onTestFinished(() => database.close())
    const memory = new Memory(database)
    memory.update('Original')
    expect(() => memory.update('x'.repeat(8001))).toThrow('instructions')
    expect(memory.read()).toMatchObject({ instructions: 'Original' })
    expect(memory.update('')).toMatchObject({ instructions: '' })
  })
})
