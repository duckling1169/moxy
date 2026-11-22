import { describe, expect, it } from 'vitest'

import { patchFiles } from './diff'

describe('patchFiles', () => {
  it('splits a multi-file git patch into per-file blocks with classified lines', () => {
    const patch = [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 111..222 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,2 +1,2 @@',
      '-old',
      '+new',
      ' same',
      'diff --git a/src/b.ts b/src/b.ts',
      'new file mode 100644',
      '@@ -0,0 +1 @@',
      '+hello',
    ].join('\n')

    expect(patchFiles(patch)).toEqual([
      {
        path: 'src/a.ts',
        lines: [
          { text: '@@ -1,2 +1,2 @@', kind: 'hunk' },
          { text: '-old', kind: 'del' },
          { text: '+new', kind: 'add' },
          { text: ' same', kind: 'context' },
        ],
      },
      {
        path: 'src/b.ts',
        lines: [
          { text: '@@ -0,0 +1 @@', kind: 'hunk' },
          { text: '+hello', kind: 'add' },
        ],
      },
    ])
  })
})
