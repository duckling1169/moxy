# Reply formatting preview

Decision: loose B/C guidance, no plain-only style A. The tuned CSS is now applied in `web/src/index.css` as `.markdown-prose`. The orchestrator prompt is not changed here.

Each image shows one reply kind in dark mode, rendered by the real `ReplyText` and `Markdown` components. Panels: B light and C structured, both with the final CSS. Phone images are 390px wide and desktop images are 1000px wide.

| Kind                        | Phone              | Desktop              |
| --------------------------- | ------------------ | -------------------- |
| Tiny ack                    | `ack-phone.png`    | `ack-desktop.png`    |
| Result report               | `result-phone.png` | `result-desktop.png` |
| Reply to several points     | `review-phone.png` | `review-desktop.png` |
| Findings and recommendation | `audit-phone.png`  | `audit-desktop.png`  |

The throwaway harness (a standalone Vite page rendering `ReplyText`) was removed so repo checks stay clean. Find it in commit `72427ba`.

## CSS (applied)

Rules live in `web/src/index.css` under `.markdown-prose`, which `PROSE` in `web/src/components/markdown-content.tsx` uses. Summary: 0.75rem block spacing, 0.25rem list item spacing, accent-mixed list markers, accent-mixed blockquote border with muted text, bordered inline code on the card background, line-height 1.6. Headings are plain semibold: h1 `base`, h2 and h3 `sm`, with 1.125rem above and 0.375rem below.

Table clipping in narrow columns is existing behavior. Prefer bullets on a phone for tables with more than three columns.

## Draft orchestrator guidance

1. Match the format to the message. A short ack or a one-line answer is plain sentences, with no structure.
2. Start with the point in one short sentence, then add detail only if it helps.
3. Use flat bullets when there are three or more parallel items (changes, checks, findings). Do not bullet a single idea.
4. When answering several of the user's points, quote each point with `>` and answer under it, or use short numbered headers when the answers are long.
5. Use small headers (`###`) only for replies with two or more distinct parts, such as what changed, how it was checked and what to decide.
6. Use a table only for comparing items across two or more attributes, and keep it to three columns or fewer.
7. Bold at most a lead-in word or the one question for the user. Put a single question last, on its own line.
8. Put supporting detail in `[[details]]` instead of making the main reply longer.
