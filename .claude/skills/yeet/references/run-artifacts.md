# Run artifacts

Read when you need the verdict, a failure packet or the proof ledger. Part of the yeet skill.


- Every non-plan Yeet run writes `.beep/yeet/runs/<branch>/verdict.json`
  (`yeet-verdict/v2`): outcome, per-lane status, repair command for each
  failed lane, packet paths, staged-only stash identity, and base-freshness
  data. Read `yeet status` or the verdict before scanning logs. `yeet status`
  is observational and writes `.beep/yeet/runs/<branch>/status.json` instead of
  replacing the latest verdict.
- Failure packets land under `.beep/yeet/packets/` with the quality-issue
  index at `.beep/yeet/quality-issue-index.json`.
- The proof shadow ledger is `<clone>/.beep/yeet/proof-ledger.ndjson` in the
  owning clone, not in the lane: every worktree cut from one clone appends to
  one shared sample, and `yeet sweep --retire` never deletes it (time-to-certainty
  ruling 71). `bun run beep yeet proof-report` (`--json` for
  `proof-shadow-report/v1`) reads it from any lane or the clone and names the
  path it read. A red lane records its input digest as an observation (ruling
  72), so a lane that fails on inputs the ledger would have reused shows up as
  a disagreement; the report is shadow-only and never skips a lane.
  `--since <iso-timestamp>` counts only rows recorded at or after that instant
  toward the enforcement bar (ruling 80's flip condition) and prints the bound.
