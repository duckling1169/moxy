---
name: preference-review
description: Reviews saved preferences for duplicates, contradictions, stale entries, misplaced content and startup-flag fit, then proposes changes for approval. Use when asked to review or tidy preferences; not for editing one preference the user already named.
---

# Preference review

Preferences are the user's standing rules. Each one costs context: entries switched on load into every fresh session, and the rest show as a title that gets searched when relevant. A review keeps them accurate and cheap.

## Steps
1. Read everything. preference_list for ids, titles and flags, then preference_get for each body. Note each entry's size in characters.
2. Check each entry for:
   - Overlap: two entries say the same thing. Merge them.
   - Contradiction: entries disagree, or a later message from the user overrides one. Ask which wins.
   - Stale: mentions tools, engines, models, repos or features that no longer exist. Update or delete.
   - Wrong home: facts about a repo belong in a relevant note linked to that repo; a recurring procedure belongs in a skill. Store pointers to documentation and avoid storing credentials.
   - Startup flag: on only if it shapes most replies or most worker briefs (tone, formatting, usage rules). Topic-specific taste stays off.
   - Title: entries that are off are found only by their words, so the title names the topic plainly.
   - Bloat: cut repetition and examples that don't change behavior. Keep the user's own wording for rules they stated.
3. Propose one list grouped by action (merge, edit, move, flip flag, delete): entry title, the change, and why, in one line each. Show new wording as a draft. Give startup size before and after, in characters, measured from the bodies.
4. Apply only what the user approves: preference_update for entries, note_search then note_create or note_update for moves to notes, skill_save for new skills. Never delete without explicit approval.
5. Report what changed and the new startup size.

## Don't
- Invent preferences from guesses about the user.
- Change a rule's meaning while tightening its wording.
- Review notes or skills here, beyond moving content into them.
