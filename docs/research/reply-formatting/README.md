# Reply formatting preview

Exploration only. Nothing in the live web app or the orchestrator prompt changed.

Each image shows one reply kind in dark mode, rendered by the real `ReplyText` and `Markdown` components. Panels, in order: A current (plain paragraphs), B light, C structured, then B and C again with the tuned CSS. Phone images are 390px wide and desktop images are 1000px wide.

| Kind | Phone | Desktop |
| --- | --- | --- |
| Tiny ack | `ack-phone.png` | `ack-desktop.png` |
| Result report | `result-phone.png` | `result-desktop.png` |
| Reply to several points | `review-phone.png` | `review-desktop.png` |
| Findings and recommendation | `audit-phone.png` | `audit-desktop.png` |

Regenerate with `npx tsx docs/research/reply-formatting/harness/shoot.ts`. The harness in `harness/` is a standalone Vite page. Sample text is in `harness/samples.ts`.

## CSS proposal

The current `PROSE` classes in `web/src/components/markdown-content.tsx` already give lists and blockquotes. The gaps are tight spacing between blocks, a plain marker, a bare blockquote, and headings that are barely different from body text. The tuned version is `harness/tuned.css`, scoped to `.chat-tuned`. Applied for real, it would replace the matching utilities in `PROSE`, using the same tokens.

```css
.chat-tuned { line-height: 1.6; }
.chat-tuned :is(p, ul, ol, blockquote, pre) { margin-bottom: 0.75rem; }   /* was 0.5rem */
.chat-tuned li { margin-block: 0.25rem; padding-left: 0.125rem; }          /* was 0.125rem */
.chat-tuned li::marker { color: color-mix(in srgb, var(--app-accent) 70%, var(--muted-foreground)); font-weight: 600; }
.chat-tuned strong { font-weight: 600; }
.chat-tuned :is(h1, h2, h3) { line-height: 1.35; margin-top: 1.125rem; margin-bottom: 0.375rem; }
.chat-tuned h1 { font-size: var(--text-base); font-weight: 650; }
.chat-tuned h2 { font-size: var(--text-sm); font-weight: 650; }
.chat-tuned h3 { font-size: var(--text-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted-foreground); }
.chat-tuned blockquote { border-left: 2px solid color-mix(in srgb, var(--app-accent) 55%, var(--border)); padding: 0.125rem 0 0.125rem 0.75rem; color: var(--muted-foreground); }
.chat-tuned :not(pre) > code { border: 1px solid var(--border); background: var(--card); padding: 0.0625rem 0.3125rem; font-size: 0.8125em; }
```

Notes from the screenshots:

- Spacing and the accent-coloured markers are what make B and C scannable. Bullets and numbers become visible anchors.
- h1 to h3 stay at `base`, `sm` and `xs`, so headings never dominate a phone screen. Small caps for h3 read as section labels, not titles. They look a bit loud on numbered points ("1. NOISY WORKER LIST"), so a plain `sm` semibold h3 could be better there.
- The accent border on blockquotes ties quoted user words to the theme and separates them from Moxy's answer.
- Tables clip inside a narrow column and scroll sideways. This is existing behavior. On a phone, prefer bullets for three or fewer columns.
- Line-height 1.6 is not a Tailwind token. The real change should add one.

## Draft orchestrator guidance

1. Match the format to the message. A short ack or a one-line answer is plain sentences, with no structure.
2. Start with the point in one short sentence, then add detail only if it helps.
3. Use flat bullets when there are three or more parallel items (changes, checks, findings). Do not bullet a single idea.
4. When answering several of the user's points, quote each point with `>` and answer under it, or use short numbered headers when the answers are long.
5. Use small headers (`###`) only for replies with two or more distinct parts, such as what changed, how it was checked and what to decide.
6. Use a table only for comparing items across two or more attributes, and keep it to three columns or fewer.
7. Bold at most a lead-in word or the one question for the user. Put a single question last, on its own line.
8. Put supporting detail in `[[details]]` instead of making the main reply longer.
