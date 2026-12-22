# Phase 3a handoff — integrated locally, draft held

Goal active; phase 3a only. Published draft #3791 remains at
`b528dd1ed6e6008feda00f5ca6d1a677e7ab0521`. Source repairs through `d157a58`
and the preserved instrumentation correction `4738e46e43` are local.
One normal merge of main `74e43a4a776307c498bb91984029407940c947c6`, containing
#3801, produced `e8abd15fc051288d3419929079c2de8000b900f3` without conflicts.
Process-only Bun 1.5.0 passed post-merge version checks; global settings stayed
unchanged. Parent owns review, PR body/provenance, root coordination and
publication permission. Benjamin alone owns hand merge. No push yet.

The canonical fingerprint writer and check now pass with only FlakeClass input
additions to the three intended seals. All other Turbo fields, TEST-10 and six
CiLaneId/CiNix inputs are preserved. The pre-write audit found one
non-blocking `turbo.json` source digest change and no executable changes.
The coordinator approved the [root-only request](history/2026-12-21-flake-policy-cache-request.json)
and its [review basis](history/2026-12-21-flake-policy-cache-review.md).
The canonical writer produced the expected root SHA-256
`1d3d15c3cc4517cd8b06c06a685915b84139d124cb13e70f1ff18dc8a4e8d57e`.
All 59 root nodes, package baselines and the qualification ledger are unchanged.
The temporary #3796 review document was removed after verifying its hash
and confirming that no retained baseline or qualification entry references it.
The post-write audit reported zero findings and 1,860 unassessed computations.

## Proposed implementation

- Shared fingerprint code classifies normalized failed-step regions exactly
  once. CI cannot erase tabbed diagnostics with a second primary-log stripper.
- Every actually failed API step must be covered in order. Unique step names
  or API timestamp intervals can attribute regions and exclude proven passed
  continue-on-error noise. The single-region/single-failure case has a bounded
  fallback. Every failed block must match; an earlier code failure prevents a
  later timeout from authorizing a retry. Missing, ambiguous or reversed step
  boundaries produce explicit manual attention with bodies withheld.
- Complete, consistent attempt history proves spent retries. Copies retain
  original execution identity; new IDs alone spend nothing. First skips or
  successes in another head run are unspent. Actual repeated executions can
  prove a spent retry. Missing timestamps, incomplete attempts, duplicate
  logical names, inconsistent pages or changed head histories require manual
  attention. Additional copied-step negative evidence cannot be overridden
  by an earlier positive runner-loss shape.
- Equivalent competing first failures are not falsely called spent: there is
  no single proved recovery owner, so they require manual attention. This is
  an unresolved ownership/parity condition, not an approved coverage waiver.
- Current head, current attempt and matching other-head histories are checked
  immediately before a POST. The hard one-retry and eight-attempt bounds hold.
- Monitor application only reports. Both settle/ready callers continue polling
  and closing correctly with zero monitor writes under CI-owned and manual
  states. Ownership messages explicitly say recovery outcomes are unverified;
  notification deduplication proves neither delivery nor a spent CI retry.
- Default-branch workflow execution, hosted runner, script-free install and
  job-scoped least privilege remain. Logs are read only for failed jobs of
  failed runs; errors withhold bodies and console metadata is neutralized.
- Integrated canonical checks pass for 3,657 repo-cli schema entries and
  4,689 spans. Main's Accounts, QualityScheduler, CiLaneId and MainVerdict
  entries remain unchanged. Proposal-added schemas and seven recovery spans
  remain; the monitor rerun span stays retired. Both catalogs converged through
  the normal main merge without another writer.
- Setup shape requires the first implicit step; a later repository step with
  the same name is not setup. Timed-out steps require failed-log coverage,
  and cancelled or unknown terminal outcomes cannot be hidden by annotations.
- Log authority rejects incomplete mixed-null outcomes even without marked
  error regions. Available timestamp contradictions, independent bounds and
  reversed known intervals are refused, including structural fallback. Safe
  absent/partial paths and separate shape/annotation runner-loss cases remain.

## Mandatory conditions before cutover

**Do not merge this draft based on local checks or an active packet.** Those
are not deployment interlocks. Full historical parity, safe reachability,
natural hosted monitor-class recovery, multiple-job recovery and delivery
under the proposed implementation remain mandatory, unless an explicitly
authorized governing contract revision justifies another rollout. The public
record below proves subsequent completion delivery only under the existing
annotation-path configuration. No waiver is adopted here.

The eight PR workflows and three safe push workflows remain proposed scope;
manual/scheduled/production events stay excluded. Another source-attributed
parity condition is terminal conclusions: the old monitor considered
`failure`, `timed_out` and `cancelled`, while CI retains the required failure-
only read boundary. Unsupported conclusions now report manual attention,
without an unsupported CI ownership claim. This does not close parity.

The verified #3796 root supplied the reviewed schema-URL source digests.
The shared-domain update stays in #3796, which precedes #3791. Pending ModelFirst
additions on #3792 are not copied; #3810 is ontology-only and not an integration
target. Credentials, worker and phase 3b stay outside this lane's changes.
Dispatch, seeded failure, manual retry, monitor, activation and external PR
changes remain unauthorized. Goal active and operator-only hand merge held.

## Evidence

The source-attributed review decisions retain the reproduced normalization,
history, copied-evidence, failed-step, unknown-outcome and clock-authority
findings. The pre-integration `d157a58` correction passed 248 tests on Bun and
Node, whole-file FlakeClass V8 coverage, package quick verification, a clean
static-estimated Fallow audit with zero introduced findings, and its exact-head
worker final-check. Three inherited monitor findings remain attributed.
These receipts retain their original scope; they do not verify the integrated
tree. Worker receipts automatically defer hosted-only gates. Avoid duplicating
those tests without a changed dependency, new failure or final batch need.

[Public metadata evidence](history/2026-12-21-existing-recovery-completion-and-workflow-samples.md)
records one existing built-in-token annotation-path retry and delivery of its
second completion event, eleven workflow/event examples and a later completed
sample with no additional retry. These observations do not establish natural
monitor-class recovery, historical parity, simultaneous multiple-job recovery
or operation of the proposed expansion. The original exclusion, conclusion
and competing-ownership acceptance conditions remain open. The coordinator
owns publication after worker verification. Hosted admission remains pending.

Nothing needs Benjamin.
