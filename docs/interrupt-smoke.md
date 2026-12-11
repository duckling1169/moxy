# Redirect smoke test

A manual test of `worker_message` with `interrupt: true`. Run it once for each engine: `claude`, `codex`, `agy`. The simulated tests cannot show how a real engine stops, so this test does.

## How a redirect works

1. The worker finishes its current tool step. Moxy does not cancel while a tool call is running. It waits up to 120 s.
2. Moxy asks the engine to stop the turn. Codex and Antigravity get an ACP `session/cancel`. Claude gets a Claw `session/stop`.
3. The turn ends as `cancelled` with the error `Interrupted by a redirect`, and `diagnostics.endedBy` is `redirect`.
4. Your message starts the next turn, which resumes the same engine session.

If the turn ends by itself first, the message just runs as the next turn. A second redirect waits for the first. Then it interrupts the turn the first one started, so the second message wins. A redirect is refused while the worker merges.

Errors that leave the worker usable:

- `still inside a tool step after N s`: the turn is still running. Nothing was stopped.
- `ignored the cancel request` or `did not stop within N ms`: the session was closed and the turn is recorded as interrupted. Send the message again.
- `cannot be stopped at a tool step`: the engine has no clean stop.

## Set up

1. Make a throwaway repo: `git init -q -b main /tmp/redirect-smoke`, add one commit.
2. Start a worker on the engine in that repo with this brief: `Create step1.txt, step2.txt ... step10.txt in the repo root. Make one file per tool call. Do not combine them.`
3. Note the time. Poll `worker_result` or look in the worktree until `step3.txt` exists.

## Redirect

1. Right after `step3.txt` appears, call `worker_message` with `interrupt: true` and the text `Stop. Write DONE.txt saying what your original goal was.`
2. Note the time the call returned and the `started_at` of the new turn.
3. Wait for the new turn to end.

## Checks

- **No partial files.** List the worktree. Every `stepN.txt` that exists is complete. Some files may exist past `step3.txt`, because the worker finishes its current step. No file is cut in half.
- **DONE.txt names the original goal.** It must say the goal was to create `step1.txt` to `step10.txt`. That shows the brief and history are still in context.
- **Same session.** Run `rotation_list` for the worker. It must show no `resume_fallback` and no new rotation. `worker_result` must show the same `nativeSessionId` before and after the redirect.
- **Latency.** Seconds from the redirect call to the `startedAt` of turn 2. Record it per engine.

## Codex only: redirect during a long command

1. Start a Codex worker with the brief `Run sleep 60 in the shell, then create done.txt.`
2. After the shell command shows as running in `worker_result` or the worker view, redirect with `Stop and write NOTE.txt saying what you were doing.`
3. Check whether Moxy waited for the command or killed it:
   - **Waited.** The redirect returned after about 60 s, and `diagnostics.toolSteps` shows the command as `completed`.
   - **Killed.** The redirect returned at once, and the step shows `failed` or the command output is cut short. That would mean Codex cancelled the tool call, so the wait for the tool step did not work for it. Note it.
   - If the call fails with `still inside a tool step`, the step ran longer than the 120 s wait. Nothing was stopped.

## What to read

From `worker_result` for the worker, for each turn:

- `status` and `error`. The interrupted turn is `cancelled` with `Interrupted by a redirect`.
- `diagnostics.endedBy`. `redirect` means Moxy ended it. `engine` means the engine ended it by itself.
- `diagnostics.stopReason`. The engine's own reason. A natural end is `end_turn`.
- `diagnostics.toolSteps` and `toolStepCount`. Each step should be `completed` for the steps before the redirect.
- `diagnostics.warnings`. A line saying the engine answered with another session id means the session changed on resume.
- `startedAt` and `endedAt`, for timing.
- `nativeSessionId` on the worker, before and after.

From `rotation_list`: no entry for this worker. A `resume_fallback` entry means the engine lost the session on resume. Record that as a failure of the redirect.

From the logs in the Moxy home folder:

- `logs/claw.log` for Claude: the `session/stop` request and any error from the pending `session/send`.
- The Moxy log for `could not be recorded` lines about the worker.
- The ACP agent's stderr, which is copied into `diagnostics.warnings` when a turn fails (Codex and Antigravity).
