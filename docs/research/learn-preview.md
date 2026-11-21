# Learn preview

## Remote iteration

The dedicated sandbox URL is `https://windows-pc.tapir-snares.ts.net/preview/index.html?preview=learn` once the coordinator publishes it. Open it on the phone while connected to the tailnet, send development requests through the ordinary Moxy chat, then refresh this same link after the coordinator updates it. No phone-side terminal or desktop access is needed. The Preview strip shows the source revision; expand it for the worktree and build time. `/preview/build.json` records the full revision, a dirty-worktree marker when applicable, source name and UTC build time.

This is the real frontend with build-time local API and live-state adapters, not a second daemon. It starts in Learn, serves only sample conversation/tasks/workers/models/quotas, and keeps composer messages, files and settings in the current tab. Refresh resets conversations, topics, appearance and column preferences. Learn's map/chat split and hidden pane persist per device under `moxy:preview:learn:*`; Preview does not read or write live localStorage preferences. Worker execution, stop/retry and notifications report that they are unavailable. A preview-only document CSP blocks network connections, including fetch and SSE; attachments use local object URLs. The root `/?preview=learn` still uses the live backend outside Learn, so use the dedicated `/preview/index.html` link for isolated review.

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

The top bar switches between Moxy and Learn. Learn uses Moxy's shared Conversation and Composer components, normal model defaults and picker, neutral dark surfaces, system type and compact controls. There is no separate tutor model selection or learning worker runtime.

The map occupies roughly two thirds of the height above chat. The shared resize handle supports mouse and touch dragging, arrow adjustments and double-click to hide the map. Explicit hide/restore controls keep either pane available on phones and desktop. Layout preferences use preview-only localStorage keys. There is no Learn-specific keyboard or visual viewport behavior.

The force graph follows [Obsidian's graph view](https://obsidian.md/help/plugins/graph) and uses [d3-force](https://d3js.org/d3-force) (ISC, Mike Bostock and Observable) for layout. Links determine node size; sample scores determine a dim-to-bright blue-gray ramp. Parent/child edges are solid and related edges faint. Hubs have labels; smaller topics reveal labels on hover, focus or zoom. Drag nodes, pan the canvas, scroll or pinch to zoom, and reset the view. Selecting a topic highlights its neighbors and opens its chat below. The alternative List is flat and alphabetical, with score bars and review-due dots. Search matches names and tags, filtering the list or dimming graph misses while retaining matching edges.

The 52 samples span Programming, AI, Math, systems and databases, with micro topics and overlapping parents. TensorFlow belongs to both Python and AI; PyTorch links to tensors, autograd, nn.Module and training loops. Linear algebra connects to tensors. Every topic has a chat and a 0–100 sample score; parent scores average their children's displayed scores. Several topics have short histories and review flags. The interactive Bayes chart remains attached to Bayes’ theorem. Scores are illustrative, with no real assessment or scheduling.

Chat starts at Home, “What do you want to learn?”. Selecting any node or list row opens its own chat; Back to home returns to the starting conversation. Visited chats remain mounted, retaining messages, drafts, pending attachments and local controls while browsing topics or Moxy. Only natural language in Home creates topics: “I want to learn Rust” adds Rust under Programming, with Ownership and borrowing and Pattern matching. A small keyword mapping chooses sample parents; repeated names reuse existing topics. There are no track forms, subtopic forms, link editors, outline, breadcrumbs, frontier or recall screens. Topics and conversations reset on reload. Attachments and responses stay local and never write to the coding leader or upload API.

Moxy’s actual conversation scroller observes its rendered size. Becoming visible pins it to the newest message after layout, including updates received while hidden and changes between desktop and phone layouts. While visible, ordinary snapshots preserve manual older-history reading; a pinned conversation follows layout changes. Scroll events during a size change do not clear that pinned state.

The layout retains the familiar shell, avoids dashboard-style cards, keeps prose readable and leaves the shared round-send composer reachable at narrow phone widths. Moxy returns home and clears the inspector. Working, Reviewing, Done, Standalone workers and quota keep their existing placement; Learn adds no global sidebar section or phone tab.
