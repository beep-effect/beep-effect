# Run artifacts

Read when you need the verdict or a failure packet. Part of the yeet skill.


- Every non-plan Yeet run writes `.beep/yeet/runs/<branch>/verdict.json`
  (`yeet-verdict/v2`): outcome, per-lane status, repair command for each
  failed lane, packet paths, staged-only stash identity, and base-freshness
  data. Read `yeet status` or the verdict before scanning logs. `yeet status`
  is observational and writes `.beep/yeet/runs/<branch>/status.json` instead of
  replacing the latest verdict.
- Failure packets land under `.beep/yeet/packets/` with the quality-issue
  index at `.beep/yeet/quality-issue-index.json`.
