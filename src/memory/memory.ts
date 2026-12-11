import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'

export type UserMemory = { instructions: string; updatedAt: string }

export const INSTRUCTIONS_LIMIT = 8000

export class Memory {
  constructor(private readonly database: Database) {}

  read(): UserMemory {
    const row = this.database.prepare('SELECT instructions, updated_at FROM memory WHERE id = 1').get() as Row
    return { instructions: String(row.instructions), updatedAt: String(row.updated_at) }
  }

  update(instructions: string): UserMemory {
    if (instructions.length > INSTRUCTIONS_LIMIT) throw new Error(`instructions must be at most ${INSTRUCTIONS_LIMIT} characters`)
    return this.database.transaction(() => {
      if (instructions !== this.read().instructions) {
        this.database.prepare('UPDATE memory SET instructions = ?, updated_at = ? WHERE id = 1').run(instructions, now())
      }
      return this.read()
    })
  }
}
