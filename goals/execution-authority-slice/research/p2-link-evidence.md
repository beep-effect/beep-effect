# P2 Session authorization link evidence (2026-12-21)

Baseline: current `origin/main` at `664f7c6feb`, containing P1 from #2853.
The scoped live-source search found no previous Session `authorizedBy` implementation.

## Runtime path

1. `makeGovernedTierGate` persists the write-ahead decision and advances its chain state.
   Only a successful append and allowed verdict produce an approval carrying
   `urn:beep:execution-authority:decision:<record.hash>`.
2. The additive `dispatchWithTierGate` callback receives that approval. Existing effect callers
   still work; refused callbacks never run. Callback execution remains inside settlement handling.
3. Ontology proposal and repair handlers resolve the authenticated actor, then require the gate's
   decision IRI before invoking the mutation service. An approving non-ledger gate without that
   link is refused. Read/export/publication dispatch behavior is unchanged.
4. `applyAndSave` constructs every applied operation from kind, partition, quad and trusted
   actor/decision arguments, replacing any caller attribution.
5. The Session journal stores optional `authorizedBy: IRI` alongside actor. Existing entries decode
   without a link; no decision is synthesized for old data or direct legacy service calls.
6. PROV-O export writes the decision as `prov:wasInfluencedBy` on each change activity beside
   `prov:wasAssociatedWith`. The existing desktop composition supplies the governed gate.

No ledger schema migration, hash-label change or cross-slice import is required. An additive
changeset covers the foundation MCP contract and affected ontology/execution-authority packages.

## Observable-state proof

`apps/professional-desktop/test/integration/execution-authority.pglite.test.ts` now calls the real
MCP mutation handler with two changes carrying forged actor/decision fields. It reads the saved
provenance journal, extracts both decision IRIs, and queries `execution_authority_decision` by
each extracted hash. Both links resolve to the sole newly appended row with verdict `allowed`;
the forged values are absent. The suite's existing egress-denial, ledger/privacy and chain checks
also pass: **5 tests**.

`packages/ontology/domain/test/Session.test.ts`: **8 tests**, including current IRI round-trip,
legacy missing-link decoding, and rejection of a malformed IRI.

`packages/foundation/capability/mcp-kit/test/TierGate.test.ts`: additive callback coverage checks
approval delivery and refused non-execution. Full `quality package-verify @beep/mcp-kit` passes
lint, audit (build/check) and docgen after correcting named Effect functions in the new test.

The new `OntologyMutationAuthority.test.ts` exercises both proposal and repair against an
approving gate with no decision link. It requires an actual `OntologyTierGateRefusal`, rather
than accepting a generic tool failure that might only signal invalid input. Final proof status
is recorded below after package verification.

## Boundaries

These targeted searches return no matches:

- `rg -n '@beep/epistemic-' packages/execution-authority`
- `rg -n '@beep/execution-authority-' packages/epistemic packages/ontology`
- `rg '@beep/epistemic-config|epistemic-domain/values/(ExecutionGrant|GrantSet|ExecutionVerdict|ExecutionRecord)|epistemic-(use-cases|server)/ExecutionLedger' packages/epistemic apps packages/_internal`

The SPEC's broad `GovernedTierGate|GovernedEgress` search naturally finds current desktop imports
from their correct execution-authority home; P1 evidence already records that distinction.

## Publication boundary

The child brief prohibits monitors, merges and additional worktrees. Current `yeet open` always
submits readiness monitoring (`Yeet.command.ts`, open description; `Handler.ts`, publish tail).
No monitor-free publication flag is present. The parent was informed and owns publication,
hosted validation and merge follow-through. Until a final PR exists, this packet stays active;
no final-PR closeout or post-merge completion claim is fabricated.

## Package handoff proof

All touched packages pass full `bun run beep quality package-verify`, including lint, package
audit (build/check) and docgen:

- `@beep/mcp-kit`
- `@beep/ontology-domain`
- `@beep/ontology-use-cases`
- `@beep/ontology-server`
- `@beep/execution-authority-server`
- `@beep/professional-desktop`

Checks ran serially. Introduced test diagnostics (named Effect functions, typed decoding,
nonempty arrays and encoded toolkit input) and the handler helper's explicit error union were
fixed before the final green package reports. No inherited failure was waived.

`bun run beep lint reflection-artifacts` passes with zero blocking or advisory findings.
Packet launcher length is 3,266 characters; manifest JSON and `git diff --check` pass.
The exact-head worker final-check runs after the implementation commit; its receipt and commit
SHA are recorded in the private parent handoff, without creating a readiness monitor.

## Final runtime run

The final run used one Vitest worker and serialized each command. **71 tests in 10 files pass**:

| Package | Suites | Tests |
| --- | --- | --- |
| MCP kit | `TierGate` | 17 |
| Ontology domain | `Session` | 8 |
| Ontology use-cases | `Session.validation` | 5 |
| Ontology server | `OntologyMutationAuthority`, `OntologyTools`, `OntologyPublishTools` | 14 |
| Execution-authority server | `GovernedTierGate` | 12 |
| Desktop | `execution-authority.pglite`, `ontology-mcp-http`, `execution-authority-recording.pglite` | 15 |

This includes real legacy direct-service proposal and verified repair behavior, both governed
handlers refusing a missing decision link, and the unchanged P1 observable-state recording suite.

Worker final-check also enforces scoped Effect/Vitest lifecycle lint. Its first run found three
introduced fixture findings. The PGlite transport now belongs to a framework-owned `it.layer`
with a five-minute hook timeout, and the unit handler layer has an explicit timeout. No baseline
finding was accepted or suppressed. Scoped lint now reports zero introduced findings; the two
modified suites pass all six tests. Because this final change touches only fixture lifetime and
hook timeout, `package-verify --quick` rechecked lint and types for ontology server and desktop;
both pass, in addition to the preceding full six-package proof.
