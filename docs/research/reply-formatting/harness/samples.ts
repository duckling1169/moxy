export type Style = 'A' | 'B' | 'C'
export type Kind = 'ack' | 'result' | 'review' | 'audit'

export const KINDS: Record<Kind, { title: string; user?: string; styles: Record<Style, string> }> = {
  ack: {
    title: 'Tiny ack',
    styles: {
      A: `Started a worker on the retry-banner fix. I picked Sonnet at medium effort because it's a small UI change in one component and doesn't need deep reasoning. I'll tell you when it's done.`,
      B: `Started a worker on the retry-banner fix, on Sonnet at medium effort. It's a small change in one component, so I didn't reach for anything heavier. I'll ping you when it's done.`,
      C: `Started a worker on the retry-banner fix, on Sonnet at medium effort. It's a small change in one component, so I didn't reach for anything heavier. I'll ping you when it's done.`,
    },
  },
  result: {
    title: 'Result report',
    styles: {
      A: `The earlier-updates collapse is merged into main. Long runs of progress messages now fold into a single "N earlier updates" row that shows the latest summary, and the open or closed state is remembered per conversation. The change touched foldable-reply.tsx, conversation.tsx and the stored-flag hook, and I added a test for the remembered state. I ran npm run check and it passed, then looked at the preview at desktop and phone width in dark mode and light mode and the row sits correctly in both. One caveat is that the fold only kicks in after three updates, so a run of two still shows both messages in full; I kept it that way so short exchanges don't get hidden. Do you want the threshold lowered to two, or is three fine?`,
      B: `Merged the earlier-updates collapse into main. Long runs of progress messages now fold into one "N earlier updates" row with the latest summary, and it remembers open or closed per conversation.

It touched \`foldable-reply.tsx\`, \`conversation.tsx\` and the stored-flag hook, plus one new test for the remembered state. \`npm run check\` passes, and I looked at the preview on desktop and phone, dark and light.

One caveat: it only folds after three updates, so a run of two still shows in full. I kept that so short exchanges don't get hidden.

Want the threshold lowered to two, or is three fine?`,
      C: `Merged the earlier-updates collapse into main. Long runs of progress messages now fold into one row you can open.

### What changed
- Runs of updates fold into an "N earlier updates" row that shows the latest summary
- Open or closed is remembered per conversation
- Touches \`foldable-reply.tsx\`, \`conversation.tsx\` and the stored-flag hook

### How I checked
- \`npm run check\` passes, with a new test for the remembered state
- Looked at the preview on desktop and phone, dark and light

### One caveat
It only folds after three updates, so a run of two still shows in full. I kept that so short exchanges don't get hidden.

**Your call:** lower the threshold to two, or is three fine?`,
    },
  },
  review: {
    title: 'Reply to several points',
    user: `1. The worker list feels noisy when nothing is running.
2. Can the model name be shorter on phone?
3. I don't think we need a settings toggle for this.
4. Why did the last worker take 40 minutes?`,
    styles: {
      A: `On the worker list, I agree it's noisy when nothing is running. I can hide finished workers after a day and keep only the active ones in view, with a link to see the rest. On the model name, yes, it can be shorter on phone: I'd drop the vendor prefix and show just "Sonnet 5.5", which fits on one line at 390px. On the settings toggle, you're right, it isn't needed, and I'll leave it out and make the new behavior the default. As for the 40 minutes, most of it was the worker waiting on a full test run twice, because a lint failure sent it back after the first pass; the actual editing took about eight minutes. One thing I need from you: should finished workers hide after a day, or after they're merged?`,
      B: `> The worker list feels noisy when nothing is running.

Agreed. I'd hide finished workers after a day and keep a "show all" link, so an idle list is mostly empty.

> Can the model name be shorter on phone?

Yes. Dropping the vendor prefix gives "Sonnet 5.5", which fits on one line at 390px.

> I don't think we need a settings toggle for this.

Fair, I'll skip it and make the new behavior the default.

> Why did the last worker take 40 minutes?

About eight of those were editing. The rest was two full test runs, because a lint failure sent it back after the first one.

One question: should finished workers hide after a day, or once they're merged?`,
      C: `Quick answers to all four, then one question.

### 1. Noisy worker list
Agreed. I'd hide finished workers after a day and add a "show all" link, so an idle list is mostly empty.

### 2. Shorter model name on phone
Yes. Dropping the vendor prefix gives "Sonnet 5.5", which fits on one line at 390px.

### 3. Settings toggle
Fair, I'll skip it and make the new behavior the default.

### 4. The 40-minute worker
- About 8 minutes of actual editing
- Two full test runs, because a lint failure sent it back after the first pass
- The rest was waiting

**One question:** should finished workers hide after a day, or once they're merged?`,
    },
  },
  audit: {
    title: 'Findings with a recommendation',
    styles: {
      A: `I audited how workers get cleaned up and found three problems. First, worktrees for cancelled workers are never removed, so I counted 14 stale ones on disk using about 2.1 GB. Second, a worker that fails during setup leaves its branch behind, which is harmless but confusing in the branch list. Third, the restart reconcile marks an in-progress worker as failed even when its process is still alive, which can happen if the daemon restarts quickly. The third one is the one that matters because it can drop real work. I recommend fixing the reconcile first, then adding cleanup for cancelled worktrees, and leaving the stray branch for later since it costs nothing. Want me to start on the reconcile fix?`,
      B: `The cleanup audit turned up three problems, and only one of them can lose work.

- **Reconcile after restart** marks an in-progress worker as failed even when its process is still alive. A quick daemon restart can hit this, and it can drop real work.
- **Cancelled workers** never get their worktree removed. There are 14 stale ones on disk, about 2.1 GB.
- **Failed setup** leaves its branch behind. It's harmless but clutters the branch list.

I'd fix the reconcile first, then the worktree cleanup, and leave the stray branch for later since it costs nothing.

Want me to start on the reconcile fix?`,
      C: `The cleanup audit found three problems. Only one can lose work.

### Findings
| Problem | Impact | Severity |
| --- | --- | --- |
| Restart reconcile marks live workers failed | Can drop real work | High |
| Cancelled workers keep their worktree | 14 stale, about 2.1 GB | Medium |
| Failed setup leaves its branch | Clutters the branch list | Low |

### Recommendation
1. Fix the reconcile first, since it's the only one that loses work
2. Then remove worktrees when a worker is cancelled
3. Leave the stray branch for later, it costs nothing

> The reconcile bug needs a quick daemon restart while a worker is mid-turn, so it's rare but real.

**Next step:** want me to start on the reconcile fix?`,
    },
  },
}
