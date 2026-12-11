export const PLAN = `## Goal

Let people reorder their saved routes from the list view, on a phone first.

## Steps

1. Add a drag handle to each saved route row and keep the row at least 44px tall.
2. Persist the order locally so it survives a reload.
3. Sync the order to the server when the connection returns, and keep the newest change if two devices disagree.
4. Announce each move to screen readers and support keyboard reordering with the arrow keys.
5. Cover the new flow with component tests and one end-to-end test.

## Out of scope

- Sharing routes with other people.
- Reordering inside the map view.

## Risks

- Long press can clash with the browser context menu on some phones. Test on both major mobile browsers before merging.
- The sync step must never drop a route. If the server rejects the new order, keep the local order and show a retry message.`

export const NOTES = `## What happened

- The first worker built the drag handle and the local ordering. It stopped early because the keyboard path was missing.
- The second worker added keyboard support but broke the row height on narrow screens. That attempt was cancelled and restarted.
- A later worker fixed the layout and merged the first half of the change.
- The sync worker failed once on a flaky test and was run again.

## Decisions

- Order is stored as a list of route ids, not as a number on each route, so a single write is enough.
- The server keeps the newest change by timestamp. Clock skew is handled by trusting the server clock.
- Drag works on touch with a short press, with a visible lift effect.

## Open questions

- Should a saved route that was deleted on one device disappear from the other device right away, or on the next sync?
- Is a message needed when two devices changed the order at the same time?

## Follow-ups

- Add an undo action after a move.
- Check the drag handle contrast in light mode.`

export const TESTING = `Run the unit tests, then try the flow by hand on a phone.

\`\`\`sh
npm test
npm run dev
\`\`\`

1. Open **Saved routes** and drag the third route above the first. The new order stays after a reload.
2. Turn on airplane mode, move two routes, then turn it off. The order reaches the server within a few seconds.
3. Use only the keyboard: focus a row, press **Alt + Arrow Up**, and check that the screen reader announces the new position.

| Check | Expected |
| --- | --- |
| Row height | 44px or more |
| Reload | Order is kept |
| Offline move | Synced later |`
