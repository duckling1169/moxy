# Phone Measurement and Review Report

## Executive Summary

### Top 5 Key Metrics

1. **Initial State Payload**: **1,315,097 bytes** (1.28 MB) uncompressed, **417,882 bytes** (408 KB) gzipped.
2. **State Payload Composition**: Conversation accounts for **79.8%** (1,049,067 B raw), tasks **9.8%** (129,234 B), workers **8.1%** (107,154 B), and learn topics **2.1%** (28,089 B).
3. **SSE Broadcast Size & Overhead**: Every single state change event broadcasts the **complete snapshot** (`1,315,268 bytes` raw / `417,931 bytes` gzip). It does not send diffs or deltas: every message, task, and worker is repeatedly serialized and transferred over SSE.
4. **Phone Load Speed (390x844, 4x CPU throttle, Fast 3G)**:
   - **First Contentful Paint (FCP)**: **3,856 ms**
   - **Time to Interactive / Composer Ready (TTI)**: **12,304 ms** (12.3 seconds)
   - **DOM Content Loaded (DCL)**: **3,800 ms**
5. **Growth Trend**:
   - **~962 bytes** per conversation turn.
   - **~2,534 bytes** per task.
   - **~582 bytes** per worker.

---

### Top 5 Phone UX Problems

1. **Hidden Cross-Navigation on Mobile**: In `WorkerDetails`, the link to navigate to the parent task (`Open task`) has `max-md:hidden` explicitly set. On mobile viewports (<768px), users cannot jump from a worker to its parent task at all.
2. **Sub-44px Tap Targets in Critical Navigation & Action Controls**:
   - **Back Button**: 36×36 px (fails Apple HIG and WCAG 44×44px / 48×48px tap target minimums).
   - **Worker Tab Selector ("Turns" / "Changes")**: segmented button items are 36px in height.
   - **Worker Composer Send Button & Copy Response**: 36×36 px icons without minimum touch padding.
   - **"Show full prompt" Toggle**: height is only 16px.
   - **Stop Worker Button**: `size="sm"` gives height 32-36px.
3. **Long Initial Rendering Delay & Giant DOM**: Loading a real conversation (1,090 turns) creates over 1,050 interactive DOM elements. On a 4x throttled mobile CPU over 3G, parsing the 1.3 MB JSON snapshot and rendering the React tree blocks the main thread for over 8.4 seconds after DOM load (TTI: 12.3s).
4. **Header Title Truncation on Narrow Viewports**: Long task titles and worker titles take up the full header without responsive line clamping or flexible subtitle wrapping. Secondary metadata (status badges, engine icons, repository branch) competes for horizontal space, pushing branch names and statuses off-screen or compressing them into unreadable ellipses.
5. **Fixed Full-Screen Modals & Redundant Back Stacks**: On mobile, the details view takes over the screen via `#tasks/:id` or `#workers/:id`. When switching between tasks and workers, history entries accumulate without a visible breadcrumb, while the `X` (close) button is hidden on mobile (`closeDesktopOnly`), leaving only the small 36px back chevron to escape.

---

## 1. Payload and Speed Measurements

Measurements were performed against an isolated second server instance running in this worktree using a copy of the active database (`4.2 MB` SQLite database).

### 1.1 `GET /api/state` Size and Composition

- **Total Raw Size**: 1,315,097 bytes (1,284.3 KB)
- **Total Gzip Size**: 417,882 bytes (408.1 KB)

#### Breakdown by Field

| Field              | Raw Bytes   | Gzip Bytes | % of Total Raw | Item Count  | Avg Bytes / Item |
| :----------------- | :---------- | :--------- | :------------- | :---------- | :--------------- |
| `conversation`     | 1,049,067 B | 347,327 B  | 79.77%         | 1,090 turns | 962.4 B          |
| `tasks`            | 129,234 B   | 48,441 B   | 9.83%          | 51 tasks    | 2,534.0 B        |
| `workers`          | 107,154 B   | 16,306 B   | 8.15%          | 184 workers | 582.4 B          |
| `learnTopics`      | 28,089 B    | 6,437 B    | 2.14%          | 59 topics   | 476.1 B          |
| `limits`           | 1,297 B     | 326 B      | 0.10%          | -           | -                |
| `orchestrator`     | 52 B        | 71 B       | <0.01%         | -           | -                |
| `settings`         | 27 B        | 47 B       | <0.01%         | -           | -                |
| `login`            | 21 B        | 41 B       | <0.01%         | -           | -                |
| `host`             | 11 B        | 31 B       | <0.01%         | -           | -                |
| `revision`         | 1 B         | 21 B       | <0.01%         | -           | -                |
| `learnHomeRunning` | 5 B         | 25 B       | <0.01%         | -           | -                |

### 1.2 Live Updates (SSE Stream)

Inspection of `src/web/server.ts` and runtime stream recording:

- **Connection Handshake**:
  - `retry: 1000\n\n`: 11 bytes
  - Initial `event: state\ndata: <JSON>`: **1,315,116 bytes** (gzip **417,894 bytes**)
- **Live Update Trigger** (e.g. posting a message, worker status change, task edit):
  - Received `event: state\ndata: <JSON>`: **1,315,268 bytes** (gzip **417,931 bytes**)
- **Observation**:
  - The live SSE stream **does not send incremental patches, diffs, or event-specific payloads**.
  - Every time `changes` fires or a message/task is updated, the server re-serializes the **entire database snapshot** (`snapshot(login)`) containing the entire conversation, all 51 tasks, all 184 workers, and all learning topics.
  - On a mobile connection (especially 3G/LTE with high jitter or metered bandwidth), every activity pulse consumes ~418 KB over the wire and requires parsing 1.3 MB of JSON on every turn.

### 1.3 Mobile Load Times (390×844 Viewport, 4x CPU Throttling, Fast 3G)

Emulated mobile environment using Playwright CDP:

- Viewport: `390 × 844` (iPhone 14 / modern smartphone width)
- CPU Throttling: `4x slowdown`
- Network Profile: Fast 3G (`562.5ms` latency, `1.6 Mbps` download, `750 kbps` upload)
- Results over 3 consecutive runs:

| Run        | First Contentful Paint (FCP) | DOM Content Loaded (DCL) | Page Load Event | Time to Interactive (TTI) |
| :--------- | :--------------------------- | :----------------------- | :-------------- | :------------------------ |
| Run 1      | 3,856 ms                     | 3,800 ms                 | 3,801 ms        | 12,316 ms                 |
| Run 2      | 3,880 ms                     | 3,822 ms                 | 3,823 ms        | 12,304 ms                 |
| Run 3      | 3,852 ms                     | 3,794 ms                 | 3,794 ms        | 12,263 ms                 |
| **Median** | **3,856 ms**                 | **3,800 ms**             | **3,801 ms**    | **12,304 ms**             |

- **Analysis**:
  - While initial assets load and paint the skeleton in ~3.8s, the page is not interactive until **12.3s**.
  - Over 8.4 seconds are spent downloading the un-cached 1.3 MB state JSON, parsing it on the throttled CPU, and instantiating React component trees for the 1,090 conversation items.

### 1.4 Growth Trend

- Each user or assistant conversation message adds approximately **960 - 1,100 bytes** to the payload.
- Each created task adds approximately **2,500 bytes** (including plan, howToTry, testing notes, status, and metadata).
- Each spawned worker adds approximately **580 bytes**.
- Without pagination or windowing, after 5,000 conversation messages and 200 tasks, `GET /api/state` will exceed **5.5 MB raw / ~1.8 MB gzipped**, making mobile load times exceed 30-40 seconds on 3G.

---

## 2. Phone Review at 390×844 (Dark Theme)

### Tested Screens & Artifacts

The following screenshots were captured into `tmp/`:

- `tmp/phone-task-details.png` (Task Details view: in-progress task `4a9b6732`)
- `tmp/phone-task-completed.png` (Task Details view: completed task `42b79f1b`)
- `tmp/phone-worker-details.png` (Worker Details view: in-progress worker `4f1ddaf3`)
- `tmp/phone-worker-completed.png` (Worker Details view: completed worker `75e9cabd`)
- Full page captures: `tmp/phone-task-details-full.png`, `tmp/phone-worker-details-full.png`

---

### Detailed Findings & Inconsistencies

#### 1. Tap Targets Under 44px

Mobile touch targets should be at least 44×44 pt (Apple HIG) or 48×48 dp (Material/WCAG AAA):

- **Back Button**: Measured at **36 × 36 px** (`min-h-9 min-w-9` on mobile, but padding and margins leave active hit area at 36px). This is the only way to exit on a phone, making mis-taps frequent.
- **Segmented Control Buttons** (`Turns (1)`, `Changes (43)`): Measured at **62 × 36 px** and **85 × 36 px**. Height is 36px instead of 44px minimum.
- **Prompt Expand Toggle** (`Show full prompt`): Text button measured at **101 × 16 px**. Very thin touch target on mobile screens.
- **Worker Message Composer Send Button**: Measured at **36 × 36 px** (`size="icon"`).
- **Copy Response Button**: Measured at **36 × 36 px**.
- **Stop Worker Button**: Measured at height **36 px**.

#### 2. Hidden or Hard-to-Reach Elements

- **`Open task` link completely hidden on mobile**:
  In `web/src/components/worker-details.tsx` (line 93):
  ```tsx
  <Button
    variant="link"
    size="inline"
    className="shrink-0 max-md:hidden"
    onClick={() => props.onNavigate({ kind: 'task', id: worker.taskId as string })}
  >
    Open task
  </Button>
  ```
  On mobile devices (`< 768px`), this button is given `max-md:hidden`. A user reviewing a worker on a phone cannot navigate back to the task that owns it.
- **No Close (`X`) Action on Mobile**:
  In `web/src/components/details.tsx` (line 74):
  `closeDesktopOnly` is hardcoded on `PanelHeader`. On mobile, only the back chevron is rendered. If a user arrived directly via URL (`#tasks/:id`), tapping Back triggers browser history pop rather than a clear dismiss or home navigation.

#### 3. Spacing and Truncation

- **Task Title vs Subtitle Density**:
  In `TaskDetails`, long task titles wrap onto 3-4 lines, pushing the subtitle and worker summary cards down.
  The subtitle (`TaskEngines`, status, repo root) is displayed as `flex-wrap gap-1.5`, which wraps irregularly on 390px viewports: e.g., the bullet `·` and the repo folder wrap onto a new line by themselves.
- **Worker Branch and Title Overflow**:
  In `WorkerDetails`, branch names such as `worktree-bankroll-daily-lab-1203fee9` take the entire width beneath the title and get aggressively truncated with `truncate`, hiding the unique commit or task identifier at the end.
- **Delivery Card ("How to try it") Padding**:
  The `Delivery` container has `px-3 py-2.5` while `DETAILS_BODY` has `px-4 py-3.5`. This nested margin/padding creates a slightly misaligned visual edge against the raw text fields (`Plan`, `Notes`, `Testing`).

#### 4. Wording and Consistency

- **Status Label Inconsistencies**:
  - In `TaskDetails`, statuses are rendered with `TASK_STATUS_LABELS[task.status]` (e.g. "In progress", "Completed").
  - In `WorkerSummary` inside `TaskDetails`, worker status is shown as a right-aligned faint text: `STATUS_LABELS[worker.status]`.
  - In `WorkerDetails`, when running, the status text is replaced entirely by `Running <Elapsed>`, whereas when completed or failed, it shows `Completed · <Model>`. The inconsistency means running workers omit the word "In progress" while completed workers display "Completed".
- **Empty States**:
  When a task has no workers, it shows `EmptyState description="No workers."`. But if testing notes or plans are missing, `Field` simply returns `null` and leaves blank vertical whitespace without placeholder hints.
