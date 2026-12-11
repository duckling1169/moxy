import type { Turn } from '@contracts/api'

const NOW = Date.now()
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

const BRIEF = (why: string, task: string, check: string) => `## Why\n${why}\n\n## Task\n${task}\n\n## How to check\n${check}`

type Seed = Pick<Turn, 'number' | 'status' | 'output'> & {
  error?: string | null
  input: string
  sender?: Turn['sender']
  model?: string
  effort?: string
  start: number
  end?: number
}

function turn(seed: Seed): Turn {
  return {
    number: seed.number,
    input: seed.input,
    sender: seed.sender ?? 'moxy',
    model: seed.model ?? 'preview-opus',
    effort: seed.effort ?? 'high',
    status: seed.status,
    output: seed.output,
    error: seed.error ?? null,
    startedAt: ago(seed.start),
    endedAt: seed.end === undefined ? null : ago(seed.end),
    diagnostics: { stopReason: null, toolStepCount: 0, toolSteps: [], warnings: [] },
  }
}

const SYNC_OUTPUT = `I added a server-side order for saved routes and the app now saves to it and reads it back. The tests pass and nothing was left out.

## What changed
- \`src/routes/order.ts\` stores the order per user.
- \`web/src/routes/use-order.ts\` saves on drop and loads on start.

## What I checked
- \`npm test\` passes, including a new test for the order store.
- I reordered routes in the preview and reloaded to confirm the order stayed.

## Not done
- Conflicts between two devices are last-write-wins. I left that as it is.`

const SYNC_FOLLOW_UP = `Done. I changed the save to retry once when the server is slow, and added a test for it.

- \`web/src/routes/use-order.ts\` now retries a failed save once.
- \`npm test\` passes.`

const RUNNING_OUTPUT = (n: number) => `Turn ${n} done. I made progress on keyboard reordering.

## What changed
- Arrow keys move the focused route up or down.
- A live region says the new position.

## What I checked
- The unit tests for the reorder helpers pass.

## Not sure about
- Whether Home and End should jump to the ends of the list.`

export const sampleTurns: Record<string, Turn[]> = {
  'sample-worker': [
    turn({
      number: 1,
      status: 'completed',
      start: 6,
      end: 5,
      input: BRIEF(
        'The user wants saved routes to be reordered from the keyboard, with screen reader announcements. Drag and drop alone locks out keyboard users.',
        'Add arrow-key reordering to the saved routes list in `web/src/routes/`. Announce each move in a live region. Do not change drag and drop.',
        'Run `npm test`, then reorder a route with the keyboard in the preview.',
      ),
      output: RUNNING_OUTPUT(1),
    }),
    turn({
      number: 2,
      status: 'completed',
      sender: 'user',
      start: 5,
      end: 4,
      input: 'Please also make Home and End jump to the first and last route.\nKeep the announcement short.',
      output: RUNNING_OUTPUT(2),
    }),
    turn({
      number: 3,
      status: 'completed',
      start: 4,
      end: 3,
      model: 'preview',
      effort: 'medium',
      input: 'The live region repeats the route name twice. Fix that.',
      output: RUNNING_OUTPUT(3),
    }),
    turn({
      number: 4,
      status: 'in_progress',
      start: 1,
      model: 'preview',
      effort: 'medium',
      input: 'Run the reorder tests again and fix what breaks.',
      output: null,
      error: null,
    }),
  ],
  'sample-sync': [
    turn({
      number: 1,
      status: 'completed',
      start: 70,
      end: 50,
      input: BRIEF(
        'Saved route order only lives in the browser, so it resets on another device. The user wants it stored on the server.',
        'Store the order per user in `src/routes/order.ts` and have the web app save and load it.',
        'Run `npm test` and reload the preview after a reorder.',
      ),
      output: SYNC_OUTPUT,
    }),
    turn({
      number: 2,
      status: 'completed',
      start: 45,
      end: 38,
      input: 'Retry the save once when the server is slow.',
      output: SYNC_FOLLOW_UP,
    }),
  ],
  'sample-flaky': [
    turn({
      number: 1,
      status: 'completed',
      start: 260,
      end: 250,
      model: 'preview-flash',
      effort: 'low',
      input: BRIEF(
        'The reorder end-to-end test fails about one run in five. The user wants it stable before more reorder work lands.',
        'Find why `tests/reorder.spec.ts` is flaky and fix the cause, not with a longer timeout.',
        'Run the spec 20 times in a row.',
      ),
      output:
        'I found the cause: the test drags before the list finishes loading.\n\nI made the test wait for the list, but I have not run it 20 times yet.',
    }),
    turn({
      number: 2,
      status: 'failed',
      start: 248,
      end: 240,
      model: 'preview-flash',
      effort: 'low',
      input: 'Run the spec 20 times and report the result.',
      output: null,
      error:
        'tsc: Type "string | null" is not assignable to type "number" (tests/reorder.spec.ts:41)\nThe run stopped before any repeat finished.',
    }),
  ],
}
