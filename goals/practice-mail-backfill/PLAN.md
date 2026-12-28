# Practice Mail Backfill Plan

## Status

The first lines of `SPEC.md` hold the goal's status.

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | pending | CSP/New Commerce quote for the EOP2 seat (term, cancellation); dry-run license assignment beside Business Premium; open the >100 GB support case; census the source PSTs (counts/sizes/nesting only). | Quote, dry-run, and case-number evidence in `history/`; PST census recorded without client-identifying names. |
| P1 Implement | pending | Author the goal-local runbook instance from r2 (staging form chosen per the nesting census, mapping-CSV pairing, tranche plan); assign the seat; enable archive + auto-expansion. | Runbook complete; seat active; archive enabled. |
| P2 Verify | pending | Prerequisite before any tranche upload: the preservation gate of `goals/oppold-corpus-salvage-restoration` has passed for the mail media, and the staging manifest derives from the preserved estate's verified census — never from ad-hoc copies. Then execute tranche 1 operator-attended; reconcile counts against that staged manifest; verify Outlook search with the attorney; gate tranches 2/3 on the support-case verdict. | Preservation-gate evidence linked; tranche-1 reconciliation + search evidence in `history/`. |
| P3 Yeet: PR to mergeable | pending | Publish the packet's runbook/evidence updates through yeet and drive the PR toward mergeable. | Checks green and zero unresolved review threads on the latest work head. |
| P4 Close | pending | Record the evidence, tick the boxes and set `status: done` in the final PR. | `bun run beep goals done practice-mail-backfill` passes. |

## P4 Closeout Checklist

The final PR sets `status: done` in `SPEC.md`, ticks its boxes and updates the phases
above. After the merge, `bun run beep goals done practice-mail-backfill` must pass.

## Execution Notes

- Every tenant mutation (license assignment, archive enablement, import job)
  is operator-attended; agent sessions prepare, verify, and record.
- Retention hold stays ON at close; releasing it is a different decision and
  a different packet.
- Mapping CSVs and PST inventories live outside the repo; `history/` carries
  counts, hashes, tranche ids, and job status only.

## Verification Commands

```sh
test "$(wc -m < goals/practice-mail-backfill/GOAL.md)" -le 4000
git diff --check -- goals/practice-mail-backfill
```
