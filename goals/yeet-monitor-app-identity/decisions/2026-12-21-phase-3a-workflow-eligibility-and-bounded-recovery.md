---
title: "Phase 3a workflow eligibility and bounded recovery"
date: 2026-12-21
reversal: "Restore monitor rerun writes and the original Check/Heavy Admit runner-loss-only path in one reviewed change"
---

The source on base `429877dbf49b8b39d73add00b49dbaea7b5855f2` makes every
current-head failed job in the branch's latest 20 runs eligible for monitor
classification. `collectRemoteWorkflowRuns` has no workflow/event filter;
`collectYeetMonitorFailedJobs` filters only head and run/job failure state.
This establishes eligibility, not proof that a POST was historically issued.
The read-only hosted census on 2026-12-21 observed Check, Heavy Admit,
Catalog Regeneration, Storybook and Vercel Deploy on feature branches. No
monitor POST audit history was available in this lane.

Admit exactly these existing pull-request workflows, whose triggers are
present in the default-branch workflow files: Check, Heavy Admit, Catalog
Regeneration, Storybook, Vercel Deploy (preview events only), Job Context
Contract PR, Hub pipe security, and Skills Update Train. Admit push events
only for Check, Storybook and Hub pipe security. The workflow trigger and
shared runtime policy are tested together. Never admit workflow_dispatch,
schedule, workflow_run, reusable workflow names, tag releases, or production
deployment pushes. The workflow only reads API data and executes default-
branch code, without checking out triggering code or reading artifacts.

**Coverage gap before cutover:** the old monitor could also attempt recovery
for manual, scheduled, and production workflows returned by its unfiltered
collector. These are intentionally not new automatic recovery grants. The
monitor reports manual attention for uncovered workflow/event pairs. The
SPEC's exact historical workflow enumeration and full parity gate remains
open; this decision is not evidence that eight workflows were actually
retried, nor authorization to merge over the gap. Parent review owns that
remaining gate. No live reruns, seeded failures, or deployment changes were
performed to manufacture evidence.

Move exactly the five existing signatures into CI: strict no-location TS2589,
failed-step timeout fingerprints, setup-step failure, all-null runner loss,
and install failure before a lane ran. Preserve annotation-proven runner
loss with no failed steps. Their existing limitations remain: install and
setup shape alone cannot prove a transient cause; one rerun is the bound,
not a new claim that a broken lockfile is environmental.

The hard bound is one rerun per job name per head SHA, followed across
attempt ids and copied job ids. A same-name job in another run at that SHA
conservatively consumes the allowance, even if that under-spends. Complete
run/job/annotation inventories are required; unknown evidence fails visibly.
The eight-attempt ceiling and current-head gate remain, and run state and
head are re-read immediately before writing. Flags can only tighten bounds.
The monitor retains compatibility names for its pure notification plan, but
its applier no longer requires a GitHub client and performs no rerun write.

Rejected: keeping monitor writes during migration (dual owners), admitting
all branch workflows (new production/manual authority), counting fresh job
ids as fresh allowances (unbounded loops), treating API/log failure as no
match (silent loss), and printing log excerpts (privacy). Historical hosted
GITHUB_TOKEN chaining and naturally occurring monitor-class rerun evidence
remain open in `history/`; no acceptance box is checked by local tests.

Keep the existing per-triggering-run workflow concurrency group. Serializing
all workflows by SHA would let GitHub replace a pending event for another
workflow. The conservative same-name cross-run inventory under-spends rather
than creating a second allowance. A spent log-based match is still classified
and reported, without another POST. Summary metadata passes through the
existing CommandNeutralizer so a job name cannot issue runner commands.

The shared timeout arm refuses mixed failing-step output containing TypeScript
diagnostics or explicit assertion/runtime errors. A timeout cannot authorize
retrying a code failure merely because both appeared in the same failed step.
This narrows recovery and adds no flake class; negative fixtures prove it.
