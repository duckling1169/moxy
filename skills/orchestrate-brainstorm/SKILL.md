---
name: orchestrate-brainstorm
description: 'Run a lean 6-part creative brainstorm: targeted brief, Frontier divergence, absolute-merit noise filter, user Stop/Adjust/Continue review, optional risk checks, and fast tiny prototypes.'
---

Keep the brainstorm fast, plain, and free of LLM scoring theater. User instructions override these defaults.

1. **Aim (Short Brief, ~6–10 lines).** Pick a concrete creative lever rather than "invent any great game" or "clone game X":
   - Break a rule / subtract a sacred cow from a familiar genre or game.
   - Medium-distance cross-pollination (core tension from one domain, familiar structure or "coat of paint" from another for 5-second grasp).
   - Target a specific feeling + sharp constraint.
     Add **targeted bans** to push models off cliché defaults (defixation) and hard objective constraints only (mouse+touch friendly, 5-second grasp, no copyrighted core). Keep balance checklists, scoring formulas, and past failure dumps OUT of Part 1.

2. **Diverge (Frontier Models — Two Modes).** Use `claude` Opus and `agy` Gemini 4 Neon (medium effort) with the `creative-ideation` skill, each in its own fresh folder with no peer visibility. Don't use `codex` Sol as an ideator: it drifts to dry homework and is token-heavy.
   - **Wide Search** _(no angle yet):_ 3 Frontier workers split across those two families with distinct Part 1 levers → ~15 raw ideas.
   - **Angle Drill** _(once the user has a concrete angle or adjustment):_ 1–2 Frontier workers generate ~5 distinct mechanical takes on that single angle.
     Every pitch uses plain, literal language and includes a **1-turn concrete snapshot** so it can be pictured on screen.

3. **Filter (Absolute-Merit Noise Removal).**
   - In **Angle Drill** mode (~5 takes), skip the filter and show all takes directly.
   - In **Wide Search** mode, strip provenance, randomize order, and run 1 Frontier worker (`codex` Sol is a strong blind filter; otherwise whichever engine has headroom) to cut ideas clearly not worth pursuing: obvious clones/reskins, dry math/homework, unreadable or fiddly UI, broken Part 1 bans, or duplicates.
   - **No floor, no cap, no target N, no numeric scores, no Canon theater.** Judge every idea on its own absolute merit: if 0 clear the bar, return 0; if all are genuinely strong, return all. Never pad.
   - Present each survivor in 2–3 plain literal sentences + its 1-turn snapshot + 1-line biggest risk / closest existing game.

4. **User Review & Refinement Loop (`Stop` / `Adjust` / `Continue`).** Present survivors plainly and let the user call each one:
   - **Stop:** Drop it, but mine _why_ it missed (hidden brief assumption, missing payoff, or taste constraint).
   - **Adjust:** Extract the exact spark + any newly uncovered taste constraints + explicit bans on the previous round's failure mode, then loop back to Part 2 **Angle Drill** for 5 fresh takes on that tightened brief. Repeat until a take hits `Continue` or the angle runs dry.
   - **Continue:** Move to Part 5 (if there's a blocker to check) or straight to Part 6.

5. **Check Unknowns (Optional — Only When Needed).** Do NOT run mandatory LLM paper playtesting by default. Only run a targeted check on a `Continue` idea when cheaper than coding:
   - Content runway audit (for dailies: do 100+ license-safe rounds exist?).
   - Adversarial human-shortcut check (for deduction/logic puzzles).
   - Prior-art differentiation check.

6. **Tiny Playable Prototype.** Text can kill duds, but seeing and playing is the only way to test real feel. Build the smallest playable core loop fast (clean dark-mode UI, no menus/meta/polish) so the user can play 3 minutes and call **Stop / Adjust / Continue**. Budget: one worker on a mid-tier model, and at most about 3 send-backs before checking with the user. Invest in full art direction (`frontend-design` / `impeccable`), content pipelines, and progression only after the tiny prototype is fun.

Record progress and worker IDs in task notes and resume on worker completion; do not poll or wait.
