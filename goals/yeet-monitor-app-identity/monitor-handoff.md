# Phase 3a handoff — draft held for review

Goal remains active. This lane owns phase 3a only. Published PR #3791 at
`ce0770bdc6` is held; the independent-review repair is local and must not be
pushed until the parent's follow-up. Parent owns PR body/provenance, review,
publication permission, merge and retirement.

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
- Only the affected repo-cli schema-catalog shard is canonically regenerated.
- Setup shape requires the first implicit step; a later repository step with
  the same name is not setup. Timed-out steps require failed-log coverage,
  and cancelled or unknown terminal outcomes cannot be hidden by annotations.

## Mandatory conditions before cutover

**Do not merge this draft based on local checks or an active packet.** Those
are not deployment interlocks. Full 3a historical workflow parity, safe
reachability, natural hosted monitor-class rerun and GITHUB_TOKEN completion-
chain evidence remain mandatory, unless an explicitly authorized governing
contract revision justifies a different rollout. No waiver is adopted here.

The eight PR workflows and three safe push workflows remain proposed scope;
manual/scheduled/production events stay excluded. Another source-attributed
parity condition is terminal conclusions: the old monitor considered
`failure`, `timed_out` and `cancelled`, while CI retains the required failure-
only read boundary. Unsupported conclusions now report manual attention,
without an unsupported CI ownership claim. This does not close parity.

No credentials, worker, phase 3b, check.yml, turbo.json or sibling packet is
changed. No live rerun, workflow dispatch, seeded failure, remote repair push,
provenance update, watch, merge or operator prompt is performed in this wave.

## Evidence

The source-attributed review decision and checkpoint record the reproductions
and commands. All 236 tests across the six scoped suites pass on Bun and Node
with V8 coverage. Final local head, worker receipt and complete
patch are recorded under the durable orchestrator results directory. A passing
worker receipt defers its hosted-only gates automatically; it is not proof of
hosted checks or a merge authorization. Parent reviews the proposal before
any repair push.

Nothing needs Benjamin.
