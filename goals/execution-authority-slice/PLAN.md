# Execution Authority Slice Plan

## Status

Status: `completed-retained`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Re-verify the RESEARCH §1-§3 inventory against current main, search for an `OptionalDefect` equivalent, and record pre-move observable state (bound address, ledger row counts, column pins) plus a seeded PGlite fixture. | Facts, the helper decision and the pre-move recordings are recorded. |
| P1 Implement | complete | P1 move: create the five packages, move the code unchanged, add the rename migration and down-migration, rename the env keys, repoint consumers and pins, retire `@beep/epistemic-config`. Then P2 link: add `authorizedBy` to the Session change journal. | The P1 and P2 acceptance criteria in `SPEC.md` are met, each in its own PR. |
| P2 Verify | complete | Run required checks and capture evidence. | Verification is green or blockers are documented. |
| P3 Yeet: PR to mergeable | complete | Publish #3799 through Yeet, pass required checks and resolve review comments. | `mergeStateStatus` is `CLEAN` and no review threads remain open. |
| P4 Close | complete | Record the closeout reflection, evidence and final PR binding. | The packet and reflection ship with #3799. |

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status execution-authority-slice completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug execution-authority-slice` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- 2026-12-21. The [durability proof](./research/durable-evidence.md) covers recovery after
  a desktop save, competing writers and partial failures. The closeout is bound to #3799.
  The completion record can be verified against the merged PR only after integration.

- 2026-12-21. Verified the move in #2853 and repeated the recording comparison, migration
  and remaining schema identifier tests. The proposal and repair tests resolve the exported
  decision to the new allowed row for each call. See
  [`research/p2-link-evidence.md`](./research/p2-link-evidence.md).

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add execution-authority-slice --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.

## Verification Commands

```sh
test "$(wc -m < goals/execution-authority-slice/GOAL.md)" -le 4000
jq . goals/execution-authority-slice/ops/manifest.json
rg -n "execution-authority-slice|GOAL.md|agentLaunchers|packetAnchorDocument" goals/execution-authority-slice
git diff --check -- goals/execution-authority-slice
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug execution-authority-slice`; add a `kind: checkpoint` file there, never edit this block._

_No checkpoint files yet._

<!-- beep:decisions:end -->
