# Hold ledger

A **hold** is a temporary dependency decision that should end one day: a
package held back from `deps:update`, an exact pin, a root override, a patch,
an OSV exception or a syncpack version group. Every hold is a record in
[`hold-ledger/claims.jsonl`](../../hold-ledger/claims.jsonl) that says why it
exists, which config entries enforce it, how to tell when it is no longer
needed, and what to do then. Contract:
[`goals/hold-ledger/SPEC.md`](../../goals/hold-ledger/SPEC.md).

```sh
bun run beep holds list                    # live holds and their confirmed verdicts
bun run beep holds why <package>           # live and tombstoned holds on one package
bun run beep holds probe <hold-id> --dry-run
bun run beep holds update --dry-run        # what deps:update would probe and unpin
bun run beep holds lint                    # cheap gate: config and ledger agree
```

## Admit a hold

You need a hold when you add a root override, a patched dependency, an OSV
package override or advisory-wide ignore (`[[IgnoredVulns]]`), a package to the
syncpack held list, or a syncpack version group that pins a version. The cheap
gate (`//#lint:holds`) fails on a root override, patch, OSV package override or
ignored advisory id that no live hold names, so the record lands in the same PR
as the config entry.

1. Pick a kebab-case `holdId` that names the reason, not just the package
   (`xml-validator-module-scope-buffer`, not `fast-xml-validator`).
2. Write the proposition (`HoldProposition` in
   `packages/tooling/tool/cli/src/commands/Holds/Holds.schemas.ts`):
   - `kind`: `syncpack-held`, `exact-pin`, `override`, `patch`,
     `osv-exception` or `version-group`.
   - `subject.packages`: every package the decision covers. A lockstep family
     is one hold (`lexical` plus `@lexical/**`).
   - `subject.anchors`: every config entry that enforces it. A
     `SyncpackHeld` anchor puts the pattern in the held list, which
     `syncpack.config.ts` reads from `hold-ledger/syncpack-held.generated.json`.
   - `assertion`: the failure the hold prevents, specific enough to re-check.
   - `falsifier`: `Scripted` when a command reproduces the failure at a known
     bad version (`controlVersion`, `failureSignature`), otherwise `Judgement`
     with the question and the rubric for answering it.
   - `exitAction`: `Unpin`, `Rewrite` (the file to change) or
     `EscalateToGoal` (the goal that owns the work).
3. Append one `hold-claim-record/v2` `Core` event; do not hand-write it,
   because its claim id is the content address of the core. Decode the
   proposition, build a `HoldClaimCore` (logical key `holdLogicalKey`, no
   `supersedes`, a lease of at most 90 days, the asserting agent), mint its id
   with `holdArrows.mint` from
   `packages/tooling/tool/cli/src/commands/Holds/internal/HoldStore.ts`, and
   append the `HoldCoreEvent` with `HoldLedger.appendEvents`, followed by an
   `Evidence` event that names the evidence you ran (see Renew for the layers).
4. Run `bun run beep holds lint --write` to regenerate the held list, then
   `bun run beep holds lint`.

Never write probe output, secrets, home paths or client data into a record:
this repository is public.

## Probe and update

`bun run beep holds probe <hold-id>` installs the control and the candidate in
a scratch directory under `~/.cache/beep/holds/` and appends a run to
`hold-ledger/runs.jsonl`.

- The control must still reproduce the recorded failure. If it passes, the run
  is `probe-broken`: the probe no longer detects the hazard. Fix the probe or
  retire the hold; never read it as a pass.
- An inconclusive run is never a pass.
- A hold reads `Flipped` only after its two newest runs both passed on the
  same candidate version.

`bun run deps:update` runs `beep holds update` before the catalog bump. It
probes every scripted hold whose lease is two-thirds spent, and probes every
flipped hold again so its retirement rests on a run against today's candidate.
It then tombstones each hold whose history, today's run included, is confirmed
`Flipped`, that exits by `Unpin`, that was probed against npm `latest`, and
that is anchored only in the catalog and the held list. The held list is
regenerated, so the same `syncpack update --target=latest` installs the
version the probe just tested. Commit the ledger, the held list and the version
bump together. If `latest` moved since the earlier passes, the new release has
to pass twice before the hold ends. A probe that cannot run keeps its hold. A
flipped hold pinned in a workspace manifest, or anchored to an override, patch,
OSV exception or version group, is reported, not retired: make that change in a
reviewed PR, then let `holds lint --write` tombstone the record once its
anchors are gone. `--dry-run` plans with the fresh runs and writes nothing.

## Renew

Renew only with fresh evidence: a new probe run whose control reproduces, or,
for a `Judgement` hold, a verdict from the `qa.judge` pin bound to the current
diff. The ledger now writes only `hold-claim-record/v2` events, whose claim
ids are content addresses, so do not hand-write a row. Build the events with
`makeHoldRenewal` (`packages/tooling/tool/cli/src/commands/Holds/internal/HoldStore.ts`)
from the current claim, the revised proposition, a lease of at most 90 days,
the asserting agent and the new evidence refs in `supportedBy`, then append them with `HoldLedger.appendEvents` from a
`layerHoldLedger(repoRoot)` program that also provides the platform services
and `Digest.layerWebCrypto`. An imported (v1) predecessor gets a `Succession`
event; a hold that comes back after a tombstone is renewed from that tombstoned
claim the same way. Evidence is never carried forward: `makeHoldRenewal` writes
an `Evidence` event only when `supportedBy` is non-empty, and a new core needs
its own `HoldClaimEvent.cases.Evidence` event naming the claim's reference.
Every ref must resolve to a record a maintainer can read: the `id` of a
`hold-ledger/runs.jsonl` probe run, or `<holdId>@<what ran>-pr-<n>` for the PR
whose body records that evidence under the same ref, with its commands and
outcomes.
`bun run beep holds why <package>` lists the refs a hold carries. Run
`bun run beep holds lint --write` afterwards. The
renewal count is the length of the chain.

## Escalate

A hold is due for escalation when its lease has run out, when its probe is
`probe-broken` and cannot be fixed, or when it has lived 180 days since its
first version. Escalation follows `exitAction`: `EscalateToGoal` opens or
updates the named goal; any other exit becomes a reviewed PR that ends the
hold or renews it with new evidence.

## Retire

A tombstone is a new version with `review: Retracted` that supersedes the live
one; the ledger is append-only, so nothing is ever edited or deleted.
`holds lint --write` writes a tombstone only when every checkable anchor of a
hold is gone; a hold that lost only some anchors stays live and keeps the lint
red until you decide.

To retire a hold by hand (its exit is done but an anchor such as a catalog
entry stays, as with `xml-validator-module-scope-buffer` once its override is
removed and its catalog version updated), append a tombstone in the same PR as
the config change:

1. Find the hold's live claim reference. A hold admitted or renewed as a v2
   `Core` event has a native reference, `{"_tag":"Native","claim":"sha256:<digest>"}`,
   copied from the `claim` field of the `Evidence` event whose `supportedBy`
   names the hold (`grep -F '"<holdId>@' hold-ledger/claims.jsonl`). A hold
   still on its v1 record has an imported reference,
   `{"_tag":"Imported","ledger":"holds","oldId":"<holdId>@<n>"}`.
2. Append a v2 `Review` event naming that reference, with `at` set to now in
   milliseconds:
   `{"version":"hold-claim-record/v2","event":"Review","claim":<reference>,"review":{"_tag":"Retracted","reason":"<what ended it, with the PR>","at":<now ms>},"at":<now ms>}`.
3. Run `bun run beep holds lint --write` to regenerate the held list, then
   `bun run beep holds lint`.

A hold that comes back later is a new record that cites the tombstone in its
evidence.
