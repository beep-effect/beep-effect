---
title: "Integrated main and limited existing completion evidence"
date: 2026-12-21
kind: checkpoint
reversal: "Revalidate catalogs after an authorized base update and correct evidence when authoritative metadata changes"
---

After #3801 landed at `ee508d0e1c5ecae87101217d42d570f2bc96f0db`, the
coordinator authorized local integration. The preserved instrumentation delta
was committed through ordinary hooks as `4738e46e43a57be832bc9fa407217505515a66f3`.
One normal merge of actual main `74e43a4a776307c498bb91984029407940c947c6`
produced `e8abd15fc051288d3419929079c2de8000b900f3`, without conflicts.
Process-only Bun 1.5.0 passed the post-merge version check; no global tool
setting changed and no feature branch was pushed.

Canonical checks verify 3,657 repo-cli schema entries and 4,689 spans on the
integrated tree. Main's Accounts, QualityScheduler, CiLaneId and MainVerdict
entries are unchanged. Five proposal-added schema entries and seven recovery
spans remain, while the monitor rerun span stays retired. The old MonitorLoop
flake-class schema is intentionally represented by its shared FlakeClass
module entry. Pending ModelFirst work on #3792 is not copied into this lane.

The coordinator-provided source-linked record in
`history/2026-12-21-existing-recovery-completion-and-workflow-samples.md`
shows built-in-token annotation-path recovery and a subsequent completion
event under the existing configuration, eleven completed workflow/event
examples and a later sample with no additional retry. It does not close
natural monitor-class recovery, historical parity, multiple-job recovery,
excluded-event/terminal coverage, competing ownership or proposed-implementation
reachability. No rollout waiver is adopted.

The 248-test Bun/Node, whole-file V8, package, static Fallow and exact-head
worker receipts at `d157a58` remain scoped pre-integration evidence. They do
not claim that the integrated tree has passed final or hosted gates.
Integrated admission belongs to the final Yeet batch.

On 2026-12-22 the coordinator approved the root-only request against the
verified #3796 source inventory. The three fingerprint seals add FlakeClass
and retain TEST-10 transit and all six CiLaneId/CiNix inputs. The canonical
writer changed only the root review and Turbo source digest relative to
that inventory. It carried all 217 package reviews, preserved 59 root nodes
and left qualification unchanged. The post-write audit reported zero
findings and 1,860 unassessed computations. The temporary upstream basis
was verified and removed after its last reference was replaced.
The PR remains draft with operator-only hand merge, no push yet.
No dispatch, activation, manual retry, monitor, new workflow, credential or
phase 3b change is authorized. Goal active.
