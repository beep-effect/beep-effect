# P1 step 3: model-first checkers

## Contract and landing order

1. Doctrine landed in #3391.
2. The three-package context scaffolder landed in #3394. Its actual sources,
   role metadata and export renderer are the fixtures' input; this slice does
   not change its seven-role legacy commands or add step 4 generators.
3. This slice adds `bun run beep lint model-first` to the required cheap-gate
   inventory. It checks role suffix/Module placement, exact source exports and
   their publish mirrors, and workspace import closures between contexts.
4. Handler-registry and proof-inventory generation, drift checks and executed
   outcome coverage remain P1 step 4. Final packet closeout remains step 5.

## Scope and baseline

The checker discovers registered workspaces through the canonical workspace
reader, including workspace globs. Files are read from model-first packages'
`src` trees and from workspace entrypoints reached by their imports; it does
not scan every source file in the monorepo. Seven-role legacy packages remain
legal until migrated. A model-first context cannot mix in legacy roles.

Role validation covers static filenames and placement. Runtime assertions about
the kinds of primary exported values remain outside this slice.

At the step-3 base there are no registered `contract`, `model`, `host` or `web`
context packages. Consequently each day-one baseline under
`standards/model-first.<rule>.baseline.json` has zero entries. This is a census
result, not a context-wide exemption. Findings are identified by exact file
and detail. The empty day-one census is the immutable ceiling: every actual
finding fails and every added baseline row is growth, even when it matches that
finding. Stale, duplicate and mismatched rule rows also fail. No Git history,
base ref or caller override can authorize exceptions; missing-base and shallow
checkouts have the same zero ceiling. There is no baseline rewrite switch.

The optional model import for a prediction screen is recorded as its exact
repository-relative `.screen.tsx` path in
`standards/model-first.prediction-screens.json`. The initial list is empty.
The exception does not allow host, handler or adapter imports.

## Enforcement

- Roles: package path/name agreement, mandatory contract/model/host packages,
  role-specific suffixes, Module directories, root composers and context files,
  retired suffixes and nested/kind directories.
- Exports: no wildcard keys or targets, every source file has an exact entry,
  entries target existing source files, a root contains only re-exports, and
  publish conditions/targets mirror the source map. The mirror is required for
  modern roles even when private, matching the actual scaffolder. Discovery-legal
  root strings, fallback arrays and condition objects normalize under the dot
  entry without losing order; malformed modern structures become findings.
- Imports: parse static imports, re-exports, import types, literal dynamic
  imports and `require`, retaining type-only provenance. Admit third-party type
  dependencies declared inside legal foundation packages while retaining the
  runtime, Node, React, driver and context boundaries. Resolve relative and
  filesystem-absolute source spellings, validated file URLs and directory indexes,
  and follow every conditional workspace export
  target through legal intermediaries. Exact and more-specific export denials
  take precedence over broader wildcards. Reject unknown workspace entries, unresolved dynamic
  imports, out-of-workspace imports, forbidden context closures, drivers in
  pure packages and Node/React boundaries. Comments and string data are not
  import edges. External third-party dependencies are terminal nodes.

## Acceptance rows covered

- The checker acceptance row: required-check registration, three separate
  baselines and planted fixtures that fail each ratchet.
- Scaffolder/new-checker compatibility: tests use actual scaffold operations
  and manifest rendering and expect zero findings without baseline additions.
- Existing scaffold story/typecheck proof remains the step-2 integration suite;
  this slice does not claim that the separate generator acceptance row is met.
- Package verification and final-check evidence are recorded in the handoff;
  a failing or unavailable proof is not a passing acceptance row.

## Local proof boundary

The 32 focused checker fixtures pass. The compatibility case includes the actual
identity, contract-kit and primitive/types manifests and source trees through
raw imports; it no longer relies solely on empty substrate doubles. Review
regressions cover the erased `type-fest` dependency, forbidden runtime mutations,
relative JavaScript/TypeScript source spellings, conditional exports and all root
entry targets. The changed test file's scoped Effect Vitest policy check also
passes. The routing-only repo-cli-kit change passes scoped
lint/typecheck package verification. Full CLI audit/docgen attempts were
interrupted by worker resource exhaustion; the orchestrator selected bounded
CLI lint/typecheck verification plus focused tests and normal worker final-check.
The parent must obtain hosted audit/docgen evidence before treating that
acceptance row as satisfied. The private handoff records each command result.

Declaration-level `import type` and `export type` are erased edges. Inline type
bindings remain runtime edges under the repository’s `verbatimModuleSyntax`
setting and are rejected for forbidden externals. Both forms failed their new
negative cases before the correction. An AST census of the twenty-four real
foundation fixture files found no inline type-binding declarations.

## Hosted review correction

The required hosted Repo Sanity lane executes `lint model-first` in both its full
and documentation-only command inventories; the local cheap gate stays in place.
Tests inspect `ciLaneStepsForTesting`, not merely the local lane list. Root and
Module-local host HTTP, MCP and route surfaces pass with the supported composers,
cluster and descriptor roots. No other behavior role gains root placement.

Prediction access follows declaring-file provenance: an exact listed screen in
the originating web package may enter its own model. Model-internal imports can
continue after that entry; a web controller cannot inherit the permission from
a listed screen or its re-exporting root. Negative cases preserve unlisted,
foreign-model, handler and host/adapter boundaries. Four new cases failed before
the hosted corrections; a separate legal model-relative closure failed before
the provenance distinction was completed. Final evidence is in the private handoff.

The completed focused suites contain forty-one checker tests and ten hosted-owner
tests. Schema-catalog and policy-fingerprint checks are current without generated
root configuration changes. A scoped Fallow diagnostic caught and removed a new
test complexity violation; the isolated metric check does not establish hosted
Fallow or coverage results. Existing CiLane comment warnings remain attributed
outside the requested repair, as directed by the parent.

The exact hosted law tasks exposed five native Map/Set allocations and one fixed
baseline version field on the candidate. Both were reproduced before replacement
with Effect collections and S.tag. This preserves membership, lookup and decoded
version behavior without an exemption or ratchet change. The previous passing
worker receipt deferred these laws to hosted CI; it did not establish their pass.

## Coverage closure

The focused V8 diagnostic on the collection/tag candidate found fourteen lines,
twenty-two statements, three functions and thirty-four branches uncovered.
Eighteen behavioral cases cover the command paths, invalid/missing export metadata,
shared-kernel and outside/unowned paths, import-equals semantics, unsupported
module expressions, asset/file resolution, package identities and ratchet integrity.
The extensionless-file case exposed and fixes an ENOTDIR probe beneath an existing
file. Unsupported malformed module edges fail closed. Simplifications remove only
fallbacks excluded by nonempty-split, length and AST-parent invariants; ordinary
invalid input still receives explicit findings. The private handoff records final
V8 counts, test results, package proof and the committed-head receipt. Coverage
baselines and thresholds are unchanged; inherited ontology rows belong to the parent.

Final focused V8 verification passes all sixty-nine tests and covers ModelFirst.ts
at 331/331 lines, 381/381 statements, 87/87 functions and 226/226 branches. Every
metric has zero uncovered units. Strict checker/test lint and Effect Vitest policy
also pass; the isolated Fallow diagnostic has no over-ceiling function. The private
handoff retains the raw V8 JSON and summary so counts can be checked independently.

## Ordered export targets and required-lane expectations

Fallback arrays are collected recursively so every candidate participates in root
purity and import closure checks. Publish mirrors preserve fallback length/order
and nested condition-key order; only top-level subpath ordering is irrelevant.
Five regression cases failed before correction. All seventy-eight focused cases
pass on Node and Bun, with Node V8 at 339/339 lines, 390/390 statements, 89/89
functions and 235/235 branches. No baseline or coverage floor changed.

Both stale Repo Sanity expectations reproduced before repair. The 129-test lane
suite now asserts the existing required checker on documentation-only and standard
paths with both changeset flag values, exact argv/order and shifted adjacent steps.
The affected property shard completed with 932 passes and three unrelated native
thread-count failures; all three pass with an empty child test home. The real host
budget and synchronous test expectation differ. Production lane enforcement and
unrelated lint/concurrency tests remain unchanged; the checkpoint and private
handoff retain attribution and proof limits.
