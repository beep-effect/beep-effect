# Friction receipts

## 2026-12-21 — Assigned lane predates the packet

- Task: begin the shared-kernel step against current main.
- Evidence: the lane initially lacked `goals/authority-context`; updating to
  `eae823ba4c` refused with `local changes ... would be overwritten by merge`.
- Resolution: preserved the pre-existing Graft wiring edits in a named local
  stash, then fast-forwarded the assigned feature branch. Existing stashes were
  left intact. The private handoff records the preservation reference.
- Prevention: provision the assigned lane at the required base before Graft
  wiring writes local configuration.

## 2026-12-21 — Canonical test assertions

- Task: add the first shared-kernel authority stories.
- Evidence: the scoped `lint effect-vitest --files` reported EV006
  `hand-rolled-data-assertion` for generic boolean assertions on Option/Result.
- Resolution: used `assertNone`, `assertSuccess` and `assertFailure` from
  `@effect/vitest/utils`; the same scoped check then reported zero findings.
- Prevention: begin schema story tests with the canonical data assertion helpers
  rather than generic assertions around Option/Result discriminators.

## 2026-12-21 — Schema reconstruction preserves values, not references

- Task: verify relay provenance retains its authority evidence.
- Evidence: the first focused run passed 10 stories and failed two pointer
  comparisons of equivalent root objects (`Compared values have no visual difference`).
- Attribution: introduced test assumption; the opaque schema validates and
  reconstructs nested data. Authority identity is structural, not object identity.
- Resolution: assert exact structural equality of root and represented principal,
  retaining the existing full-shape serialization and immutability assertions.
- Prevention: test schema value equality rather than pointer retention.

## 2026-12-21 — Bounded proof admission has no progress receipt

- Task: run the full shared-domain package proof after the focused stories.
- Evidence: `bounded-check bun run beep quality package-verify
  @beep/shared-domain` waits on `worker-heavy.lock`; its redirected log remains
  empty until admission. The named wrapper is the required resource boundary.
- Resolution: retain the serialized bounded proof; do not bypass the lock or
  replace the full proof with a quick check.
- Prevention: have the wrapper emit an admission receipt identifying the command
  class and queue state, without exposing process arguments or machine ids.

## 2026-12-21 — Full proof catches Effect API and module documentation laws

- Task: prove the new shared-domain kernel with full package verification.
- Evidence: the first package proof passed lint but reported
  `missingPipeableSignature`, `missedPipeableOpportunity`, `newSchemaClass`
  and missing module `@since` headers.
- Attribution: introduced source and documentation defects, not inherited reds.
- Resolution: add dual overloads and data-last story assertions, use schema
  `.make` and pipe composition, and document each new barrel module.
- Prevention: include the Effect language-service build and fileoverview docgen
  validation in the first edit loop; generic Biome and runtime checks do not
  prove those laws.

## 2026-12-21 — Doctest include is one comma-separated selector

- Task: mark only the new authority examples with the canonical doctest command.
- Evidence: repeating `--include` is rejected with `Expected: at most 1 value`;
  the command accepts comma-separated globs in one flag. No rewrite ran.
- Resolution: use one comma-separated include value, preserving package scope.
- Prevention: spell out selector cardinality in the focused JSDoc edit-loop recipe.

## 2026-12-21 — Test typecheck preserves encoded input types

- Task: rerun full package proof after the Effect API fixes.
- Evidence: source build and docgen passed; the test check reported
  `schemaDecodeUnknownOnKnownInput` and `yieldInCallArgument` in the new story.
- Attribution: introduced test typing/style defects. Runtime stories were green.
- Resolution: use typed `decodeEffect`/`decodeOption` for already encoded values,
  retaining unknown decoders for deliberately incompatible wire inputs, and
  bind encoding effects before assertions.
- Prevention: run the package's test typecheck as part of the full proof; a
  green Vitest execution does not prove the Effect language-service test rules.

## 2026-12-21 — Reuse the provenance JSON schema

The round-trip story passed while the scoped lint check caught two instances
of `beep(no-inline-schema-compile)` in `Authority.story.test.ts`. The encoder
and decoder now share one module-level JSON schema. Include changed test files
in the scoped lint pass before submitting the package proof.

## 2026-12-21 — Check package scripts and generated codec cases with the first examples

The first 24 executable examples in shared-domain made the package eligible for
doctests. The package script check reported two missing entries. The schema-first
check also found 15 codec assertions without a property test in the authority
stories. Run the package script generator after marking the first examples and
round-trip generated provenance values alongside the fixed examples.

The property passed at runtime but the package check reported TS2741. The
generator inferred the fields of the opaque schema. Construct the branded
value with `Provenance.make` before encoding it and check the test types as
part of the same change.

## 2026-12-21 — The first doctest changes the package cache record

After generating the doctest scripts, `bun run beep cache audit --json` found
nine instances of `configuration-drift` and one `unreviewed-expansion` for
`@beep/shared-domain#doctest`. The scripts table feeds every command digest.
The shared Vitest setup work in #3801 also updates this package record.
Review the [affected computations](shared-domain-doctest-cache-review.md)
against the integrated base before regenerating the record. Verify that the
unit tests, property tests and doctests all retain the glob dependency.
