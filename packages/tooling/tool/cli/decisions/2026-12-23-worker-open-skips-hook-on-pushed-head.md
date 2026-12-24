---
title: On a worker, yeet open runs no pre-push hook for a head the remote branch already holds
date: 2026-12-23
reversal: Drop trustPushedHead from runYeetOpen and runYeetPublish; the push step then always runs the hook.
governs:
  - src/commands/Yeet/internal/Handler.ts#skippingProvedHook
enforcedBy:
  - test/yeet-command-wiring.test.ts#published commit identity
---

Git runs the pre-push hook even when the push has nothing to send, so an agent that pushed its head and then ran `yeet open` paid for the hook twice. On the `worker` compute profile, `open` (and `publish`, which takes the open posture there) now asks the push remote for the branch first. When it already holds the exact head, the push runs with `--no-verify`.

The push still runs instead of being skipped: it sets the upstream, and Git remains the judge of whether the branch can move. The remote is read live, never from the tracking ref. An absent branch, another head, a failed read or more than one push URL keeps the hook. Other profiles are unchanged.
