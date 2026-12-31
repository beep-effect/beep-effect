# Engineering alignment delivery

Track outcomes in the [acceptance contract](SPEC.md). Each step includes its
consumer changes and tests. Preserve existing readers until their replacements
pass compatibility checks.

| Step | Status | Evidence required |
| --- | --- | --- |
| Establish the architecture rules | in-progress | Paired fixtures for a Review command, event and aggregate, plus Intake host and domain imports. Check unreadable inputs and generator parity. |
| Verify merge queue admission | in-progress | [Merge queue decision](decisions/2026-12-30-merge-queue.md). Test event-bound workflow inputs and all three required checks. [Queue-lab rehearsal](research/queue-admission.md#hosted-rehearsal-on-queue-lab) verified withdrawal during a build and landing after readmission. The lab required only one check. Verify all three on the same merge group before enabling main. Preserve direct gated merges without a queue. Save and verify the rollback configuration before activation, then record accepted and refused merges and update operator instructions. |
| Reconcile enforcement | in-progress | [Edit feedback measurements](research/edit-feedback.md) cover hook processes. Law and standards coverage, temporary finding counts, safe edit measurements, CI selection tests and documented repairs. |
| Migrate GitHub Commands | complete | [Caller replay and isolated declarations](research/github-commands.md) cover all 11 baseline files, escaping, identity, exact exports and rejection of obsolete imports. |
| Migrate remaining shared code | in-progress | [Eight foundation packages](research/foundation-declaration-tags.md) retain their emitted types. [Registry census](research/registry-consumers.md) accounts for all 571 external baseline consumers. Compare identity snapshots, schema examples and actual consumers. |
| Vendor Alchemy | in-progress | [Offline install and consumer checks](research/alchemy-consumers.md) cover the 29 archives and both search profiles for Intake, Matters and Review on Linux x64. [Dependency reversal](research/alchemy-consumers.md#reversing-the-dependency-pin-at-0430d555e8c) compares the previous and restored pins against identical consumers. [Upstream repinning and exact tree restoration](research/alchemy-consumers.md#repin-from-upstream-and-restore-the-original-tree) cover the candidate build at the same Beep revision. |
| Qualify Alchemy and implement Review | in-progress | [Storage inventory and file replay](research/practice-storage.md). Reproducible verifier, command and lock invariants, concurrent histories, recovery and old-reader rollback. |
| Migrate Matters and Intake | in-progress | [Intake message assessment](research/intake-questions.md) covers settlement and question choices. Preserve access, attribution and refusals. Translate foreign contracts in hosts. Verify both practice apps. |
| Migrate UI and sites | in-progress | [Chromium checks](research/ui-browser-2026-12-29.md) cover shared controls and the OIP contact form. Verify the remaining kit and applications in browsers. |
| Prove completion | pending | The [workspace census](research/workspace-census.md) compares the baseline with #4291. Reconcile the full inventory on a clean revision, remove temporary allowances, publish results and follow the [goal closure procedure](../README.md). |

## First boundary tests

| Change | Expected result |
| --- | --- |
| Put RecordVerdict in commands/RecordVerdict.command.ts with Command and decide | Accept in Review domain |
| Rename the file to Save.command.ts while retaining the command name | Reject and name the correct destination |
| Mix a service port into the command file | Reject the misplaced declaration |
| Put VerdictRecorded.event.ts outside events/ | Reject the folder |
| Import a declared public Review contract from Intake host | Accept |
| Move that import into Intake domain | Reject and direct translation to the host |
| Remove the host dependency or declare it only for tests | Reject the runtime import |

## Decisions

- [Adopt @alchemy.run/domain for every applicable business model](decisions/2026-12-29-alchemy-domain.md)
- [Give Matters, Intake and Review independent business ownership](decisions/2026-12-29-business-ownership.md)
- [Finish the whole Beep migration before platform work](decisions/2026-12-29-complete-migration.md)
- [Business domains know only their own contract, kernel and permitted foundation code](decisions/2026-12-29-cross-slice-imports.md)
- [Use four declaration tags and verify the public API](decisions/2026-12-29-documentation-tags.md)
- [Apply proven safe fixes to the edited file and report remaining violations](decisions/2026-12-29-edit-feedback.md)
- [Permit checked hazard warnings inside function bodies](decisions/2026-12-29-hazards.md)
- [Require proofs and bounded search for affected Alchemy models](decisions/2026-12-29-model-verification.md)
- [Block affected merges after a reproducible nightly model violation](decisions/2026-12-29-nightly-violations.md)
- [Name packages by slice and layer](decisions/2026-12-29-package-names.md)
- [Keep feature pushes fast and offer affected checks on demand](decisions/2026-12-29-push-policy.md)
- [Use a durable local Alchemy history for Review verdicts after a reversible import](decisions/2026-12-29-review-history.md)
- [Ban inline suppressions in owned code](decisions/2026-12-29-suppressions.md)
- [Share controls and semantic tokens while applications own branding and preferences](decisions/2026-12-29-ui-ownership.md)
- [Apply the owned-code taxonomy to the shared UI kit](decisions/2026-12-29-ui-taxonomy.md)
- [Clear every inherited violation in Beep-owned code before starting platform work](decisions/2026-12-29-zero-inherited-violations.md)
