# P2 Session authorization link evidence (2026-12-21)

The integration baseline was `664f7c6feb`, containing the slice move from #2853.
The Session journal at that revision carried no decision link.

## Rechecking the move

The [P1 evidence](./p1-move-evidence.md) includes the original behavior and migration
measurements. The December 21 comparison of the recordings was byte-identical after
mapping the declared table prefix. Both migration tests and the remaining epistemic
schema identifier test passed again. The retired package list and environment keys
still reflect the move. The [P1 pull request](https://github.com/beep-effect/beep-effect/pull/2853)
records the package checks for the move. The package checks below cover the link change.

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

No ledger schema migration, hash-label change or cross-slice import is required. All six
affected workspaces are private, so no release note is published.

## Observable-state proof

`apps/professional-desktop/test/integration/execution-authority.pglite.test.ts` exercises
two approved MCP calls using isolated transports. Each transport approves one mutation.

- The proposal removes Alice's name and adds Carol's. Both inputs supply forged actor and
  decision fields. Both results have the authenticated actor and the same trusted IRI.
  The file delta has one removal and one addition. The journal contains no forged values.
- A separate ontology violates a SHACL property constraint. Validation returns a repair
  proposal. Applying that proposal through MCP produces a conforming ontology. The test
  checks the proposal ID, verification, operation count and decision links.

For each call the test compares the number of journal links and applied operations with
the input count. It reads the ledger immediately before and after the mutation, checks
that every link names the sole new decision and queries the database by the exported
hash. Exactly one row resolves with verdict `allowed`. The suite passed all six tests,
including the existing egress, privacy and chain checks.

`packages/ontology/domain/test/Session.test.ts`: **10 tests**. The suite includes a fixed
decision link, a legacy entry and a malformed IRI. A property test generates valid IRIs
from the shared schema. It checks both additions and removals for each IRI, verifies the
link after a round trip and checks that old entries still encode without the field.
A second property generates whole change operations and compares each decoded result
with the original using the schema's equivalence. All ten tests passed together after
a frozen install. The [cache review](./p2-cache-review.md) covers the test dependency.

`packages/foundation/capability/mcp-kit/test/TierGate.test.ts`: additive callback coverage checks
approval delivery and refused non-execution. Full `quality package-verify @beep/mcp-kit` passes
lint, audit (build/check) and docgen after correcting named Effect functions in the new test.

The new `OntologyMutationAuthority.test.ts` exercises both proposal and repair against an
approving gate with no decision link. It asserts `OntologyTierGateRefusal` specifically so an
unrelated input error cannot satisfy the test.

## Boundaries

These targeted searches return no matches:

- `rg -n '@beep/epistemic-' packages/execution-authority`
- `rg -n '@beep/execution-authority-' packages/epistemic packages/ontology`
- `rg '@beep/epistemic-config|epistemic-domain/values/(ExecutionGrant|GrantSet|ExecutionVerdict|ExecutionRecord)|epistemic-(use-cases|server)/ExecutionLedger' packages/epistemic apps packages/_internal`

The SPEC's broad `GovernedTierGate|GovernedEgress` search naturally finds current desktop imports
from their correct execution-authority home; P1 evidence already records that distinction.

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

## Focused runtime checks

Across the suites below, **74 tests in 10 files passed** with one Vitest worker per command.
The desktop row includes the six-test rerun after adding the governed repair case.

| Package | Suites | Tests |
| --- | --- | --- |
| MCP kit | `TierGate` | 17 |
| Ontology domain | `Session` | 10 |
| Ontology use-cases | `Session.validation` | 5 |
| Ontology server | `OntologyMutationAuthority`, `OntologyTools`, `OntologyPublishTools` | 14 |
| Execution-authority server | `GovernedTierGate` | 12 |
| Desktop | `execution-authority.pglite`, `ontology-mcp-http`, `execution-authority-recording.pglite` | 16 |

This includes real legacy direct-service proposal and verified repair behavior, both governed
handlers refusing a missing decision link, and the unchanged P1 observable-state recording suite.

The initial scoped Effect/Vitest check found three fixture issues. The transport now
belongs to a framework-owned `it.layer` with an explicit hook timeout. An independent
client also needs its own transport to keep the previous session header out of its
initialization request. No inventory exemption was added.

## Post-merge durability correction

The successful-path results above describe #3780. Its review exposed persistence-order and
recurring-state overwrites that those checks did not cover. The follow-up protocol and fault
evidence are in [durable-evidence.md](./durable-evidence.md); graph source now records the exact
immutable artifact pointer, rather than relying on fingerprint-only filenames.
