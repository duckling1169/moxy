# Learn preview

## Remote iteration

The dedicated sandbox URL is `https://windows-pc.tapir-snares.ts.net/preview/index.html?preview=learn` once the coordinator publishes it. Open it on the phone while connected to the tailnet, send development requests through the ordinary Moxy chat, then refresh this same link after the coordinator updates it. No phone-side terminal or desktop access is needed. The Preview strip shows the source revision; expand it for the worktree and build time. `/preview/build.json` records the full revision, a dirty-worktree marker when applicable, source name and UTC build time.

This is the real frontend with build-time local API and live-state adapters, not a second daemon. It starts in Learn, serves only sample conversation/tasks/workers/models/quotas, and keeps composer messages, files and settings in the current tab. Refresh resets everything, including appearance and column preferences; Preview does not read or write live localStorage preferences. Worker execution, stop/retry and notifications report that they are unavailable. A preview-only document CSP blocks network connections, including fetch and SSE; attachments use local object URLs. The root `/?preview=learn` still uses the live backend outside Learn, so use the dedicated `/preview/index.html` link for isolated review.

The existing server serves the nested static directory behind its normal Tailscale identity checks and path containment. There is no new runtime, build endpoint, service worker, public host or Tailscale Serve mapping. Publishing does not need a daemon restart.

From the selected feature worktree, after verification and a scoped commit, the coordinator runs these foreground commands for both first publication and later updates:

```powershell
npm.cmd run preview:build
npm.cmd run preview:publish -- --static-dir "C:\Users\Adam\Documents\Coding\js\moxy\web\dist"
```

The absolute target must be the existing daemon's served static directory; the path above is the standard repository install on this host. Verify it before publication if the install location changes. Build stages a self-contained artifact in the feature worktree's `web/preview-dist`, with `/preview/` asset URLs. Publish requires a successfully staged index, assets and metadata, validates the resolved preview target, copies assets first and atomically replaces only the preview document last. It never replaces the live index or live assets, and an invalid stage leaves the published document usable. Old hashed preview assets remain available to open tabs. Do not clear the destination before building or publishing.

Ordinary `npm.cmd run build` / `web:build` preserve independently published preview files because production Vite builds do not empty `web/dist`. They retain old hashed live assets too. An explicit manual removal of `web/dist` removes the preview and requires the two publication commands again. `npm.cmd run web:preview` builds both entries and serves them through a temporary fake-backed daemon for desktop/mobile verification; it does not publish to the running daemon.

Viewport regression checks use Chromium at 360×640, 393×852 and 390×946, simulated safe-area insets, and visual-viewport keyboard-like resize/pan/restore. They check nav bounds, one bottom inset, composer visibility and page containment. These are emulation checks; native iPhone Safari, installed-app chrome, the physical home indicator and a real software keyboard still require phone review.

## Interface samples

This Operate/Read preview extends the existing Moxy shell with its neutral dark surfaces, system type, compact controls and semantic warning color. The top bar switches between Moxy and Learn; learning agents also appear among standalone workers. The concept frontier carries state and the learning conversation gets the reading space on desktop and phones.

The samples use a two-state transition and an interactive Bayes probability example. A learner who is unsure receives a foothold and a smaller question. Recall begins on a fresh screen and withholds explanatory aids until a learner attempt. The shared Moxy composer uses local preview transport; responses, attachments and new tracks exist only in local preview state and reset on reload. Concept evidence does not grant mastery. The controls and examples are illustrative rather than a learning service. Mermaid rendering is future work.

The topic explorer borrows linked-note navigation from the supplied Obsidian graph and local-neighborhood examples. Fourteen stable-ID sample topics branch from Math through Probability and Linear algebra to Bayes’ rule and Markov chains. The map shows two levels below the selected topic, with solid hierarchy edges and dashed related links; selecting a branch reveals its neighborhood. Phones use an indented connected layout with readable labels. The expandable outline shares selection, and breadcrumbs, subtopics and bidirectional related navigation connect the readable topic details. Existing local learning conversations open from their attached topics.

New subtopics receive unique IDs, even when titles repeat. Related-link choices exclude self and existing links; only existing topic IDs can be linked. Hierarchy is built only by adding a fresh child, so it cannot create cycles. New tracks default to the selected parent topic and allow another location to be chosen. Arbitrary goals receive a neutral starting assessment, rather than the Markov sample lesson. This browse hierarchy is separate from each track’s prerequisite/evidence DAG and makes no mastery claim.

The explorer retains its selection, mode and expanded branches while visiting learning conversations or Moxy. Visited preview sessions remain mounted so each retains its messages, draft, pending attachments and local controls while another track is open. Recall and ordinary Bayes practice have separate sessions. All of this resets on reload; there is no graph persistence, backend learning runtime, automatic assessment or graph reparenting in this preview. Attachments and responses stay local and never write to the coding leader or upload API.

Moxy’s actual conversation scroller observes its rendered size. Becoming visible pins it to the newest message after layout, including updates received while hidden and changes between desktop and phone layouts. While visible, ordinary snapshots preserve manual older-history reading; a pinned conversation follows layout changes. Scroll events during a size change do not clear that pinned state.

The layout retains the familiar shell, avoids dashboard-style cards, keeps prose readable and leaves the shared round-send composer reachable at narrow phone widths. Moxy returns home and clears the inspector. Working, Reviewing, Done, Standalone workers and quota keep their existing placement; Learn adds no global sidebar section or phone tab.
