# Model-first standard friction receipts

## 2026-12-21 — stale assigned lane and missing declarations

- Task: implement P1 step 3 against the landed doctrine and scaffolder.
- Evidence: the assigned branch lacked the packet and required a fast-forward
  to the brief's `origin/main` baseline. Restoring pre-existing Graft wiring
  produced modify/delete conflicts; the original files were restored and the
  named backup stash retained. The first CLI invocation could not resolve
  `@beep/utils`; a frozen install in the assigned lane restored dependencies.
- Prevention: prepare assigned lanes from the requested base and provision their
  dependencies before launching implementation.
- Evidence: raw package `tsrs` reported missing upstream declaration outputs
  (`TS6305`). Use package-verify's upstream build closure for the authoritative
  package proof rather than interpreting these as introduced source errors.

## 2026-12-21 — lint registration has two owners

- Task: add `lint model-first`.
- Evidence: registering the command in `Lint.command.ts` alone let the early
  entrypoint routing select the root lint sweep. It was interrupted; adding the
  name to `repo-cli-kit/cli/LintRouting.ts` routed the scoped command correctly.
- Prevention: derive early lint routing from the command inventory, or give the
  command-registration workflow a parity assertion. This slice adds an assertion
  for its routing and required-lane registration.

## 2026-12-21 — cancelled verification and scanner complexity

- Task: verify the step 3 implementation on the shared worker.
- Evidence: a T3 server restart cancelled the package verification helper
  before it returned a result. The proof was restarted under the shared heavy
  job lock; the cancelled attempt is not counted as passing evidence.
- Prevention: serialize package proofs through the orchestrator's lock and
  preserve command results independently of the interactive session.
- Evidence: a diagnostic over a scratch copy of the new scanner alone found
  several functions above the cognitive ceiling. The implementation was split
  into export-map, role-grammar and graph traversal helpers; the same diagnostic
  now places every function within the cognitive and cyclomatic ceilings.
- Prevention: check function complexity while designing each scanner stage,
  before requesting the expensive package proof. This diagnostic has no
  dependency/coverage graph and is not a replacement for the repository gate.

## 2026-12-21 — full CLI docgen exceeds the shared-worker envelope

- Task: collect package handoff proof for the CLI.
- Evidence: two full verification attempts ended without a terminal result
  during server restarts. The orchestrator attributed the restarts to
  package-wide docgen resource use and prescribed a bounded lint/typecheck
  verification for this package, focused tests and normal worker final-check.
- Attribution: environment/resource limitation, not a passing docgen result.
  Full audit/docgen verification remains a hosted requirement for the parent.
- Prevention: run shared-worker proofs under memory/CPU limits and route
  package-wide CLI docgen to a runner with the measured memory envelope.

## 2026-12-21 — empty substrate doubles hid a scaffold compatibility failure

- Task: independently review the step 3 checker against the real scaffolder.
- Evidence: the new live foundation fixture reproduced a rejection of
  `identity/src/Id.ts` importing `type-fest` only for types. Nine review cases
  failed before remediation while the original fourteen passed. The earlier
  fixture's empty identity and contract-kit source doubles had hidden the error.
- Fix: preserve type-only edge provenance, use actual foundation sources in the
  scaffold compatibility proof, and retain negative runtime/boundary assertions.
  Resolve relative source spellings, traverse every conditional source target,
  check actual root entry targets and honor explicit export denials. All thirty-two
  focused cases pass without baseline additions.
- Prevention: scaffold compatibility proof must include its real dependency
  closure. Static import graph coverage needs alternate source spellings,
  non-first conditions and manifest-selected root files, not only direct imports
  and conventional filenames.

## 2026-12-21 — inline type bindings preserve runtime module edges

- Evidence: both new inline import/export negative cases failed while thirty
  existing cases passed. `verbatimModuleSyntax` retains empty module loads for
  inline bindings, so treating them as erased weakened the foundation boundary.
- Fix: classify import/export declarations through declaration-level type-only
  flags; retain import-type nodes and type-only import-equals handling.
- Prevention: test emitted module-edge semantics, not only binding kinds. The
  actual foundation closure contains no inline type-binding declarations.

## 2026-12-21 — local lane registration did not prove hosted enforcement

- Evidence: the local cheap-gate assertion passed while the actual hosted Repo
  Sanity inventory contained no model-first command. Hosted review also exposed
  root protocol placement and declaration-provenance errors missed by isolated
  screen fixtures; four new cases reproduced them before remediation.
- Fix: test the actual hosted command inventory, documented minimal host layouts
  and re-exported prediction closures with explicit helper-boundary negatives.
- Prevention: each required-check acceptance test must reach the command plan
  executed by the hosted workflow. Test allowed closures through package roots,
  retaining both declaring-file and package provenance.

## 2026-12-21 — broad policy contains laws absent from scoped oxlint

- Evidence: strict scoped oxlint and worker final-check passed, while hosted Lint
  Policy failed exact package `lint:laws` on five scanner Map/Set allocations and
  root `lint:schema-tag-idioms` on a fixed version field. Both failures reproduced
  on the candidate with their actual package selectors before correction.
- Fix: use Effect collections and the fixed-tag schema constructor without
  exemptions or baseline changes; replay both exact hosted tasks.
- Prevention: use hosted task outcomes to select the owning law command. A scoped
  linter or worker-deferred receipt cannot stand in for an unexecuted law.

## 2026-12-21 — branch coverage exposed a filesystem candidate error

- Evidence: the initial focused V8 run left fourteen lines, twenty-two statements,
  three functions and thirty-four branches uncovered. New behavior cases passed
  sixty-eight tests and reproduced ENOTDIR for a direct extensionless file when
  resolution also probed its impossible index.ts child.
- Fix: omit directory-child probes when the target is already a file, preserving
  extension alternatives; cover metadata, command, import and ratchet refusal
  paths. Unsupported malformed module expressions now fail closed.
- Prevention: include direct files, directories, extension substitutions and
  non-code terminals in resolution fixtures. Test the command's typed refusal
  through Result rather than coupling error assertions to Cause stack annotations.

## 2026-12-21 — ordered exports and hosted lane goldens

- Evidence: five new cases reproduced missed nested fallback traversal and
  reordered condition precedence. Separately, two hosted property assertions
  omitted the required model-first command from ordered Repo Sanity expectations.
- Fix: recurse through arrays and compare nested target structures in evaluation
  order, keeping top-level subpath order irrelevant. Update full/docs-only lane
  goldens and assert the checker argv and adjacent shifted positions.
- Prevention: test legal fallback shapes and precedence-sensitive conditions,
  and update every command-inventory suite when adding required enforcement.

The full affected property shard also exposed three unrelated thread-count
assertions: synchronous host detection expected one thread while the command read
a host-budget file specifying three. All three pass in an isolated child test
home without that file. A first control could not start because mise trust state
was absent; invoking already-installed runtimes directly allowed the same bounded
control without changing real config or simulating CI. Preserve environment
attribution separately from checker correctness and hosted proof.

## 2026-12-21 — codec-heavy fixtures need generated schema coverage

- Evidence: hosted schema-first reported SFV4-arbitrary-tests for three codec
  uses in model-first-checkers.test.ts. The real detector reproduced the finding
  on the published source and returns no finding after the correction.
- Fix: derive JSON export records from the schema and round-trip them through
  the existing fixture codecs, asserting key sequence and complete serialized
  structure/order. All ordered-export enforcement assertions remain intact.
- Prevention: add schema-derived properties when fixture codecs become a shared
  test boundary; scoped lint alone does not run every schema-first detector.

## 2026-12-21 — discovery compatibility and ratchet authority

- Evidence: thirteen corrected regression cases failed while four shape controls
  passed. Object-only manifest decoding rejected legal workspace export roots;
  absent mirrors passed, and a matching added baseline row hid a finding.
- Fix: normalize discovery-legal root forms, require scaffold mirrors and reject
  growth beyond the accepted empty day-one ceiling. Retain actual findings even
  when the working baseline names them.
- Prevention: test unrelated workspaces and real scaffolder output, plus an
  attempted matching exception with no base ref and shallow metadata. Compare
  baseline authority to the original census rather than trusting the edited row.

## 2026-12-21 — filesystem spellings must retain architecture boundaries

- Evidence: thirty-eight forbidden/outside/unresolvable import cases passed the
  old checker while eight safe controls passed. Absolute paths and file URLs
  fell through to the unknown-package branch. Native Bun URL conversion also
  accepted malformed percent/UTF-8 or returned an empty destination.
- Fix: validate URL pathnames with typed codecs, reject NULs and unusable output,
  then apply the same role, containment and transitive checks as relative edges.
- Prevention: test the concrete production Path provider alongside memory
  fixtures, retain safe percent/query/fragment controls, and run compiler laws
  as well as runtime tests. A generic decoder/untyped catch first failed the
  package check; a native-helper alternative exposed the Bun discrepancy.

## 2026-12-21 — file selection must precede directory fallback

- Six of twenty-six new cases failed because extensionless imports collected
  shadowed directory indexes alongside resolved files. Exact unsuffixed files
  also collected suffixed alternatives.
- Select files before index fallbacks. Preserve explicit directory intent before
  normalization and keep separately declared export alternatives independent.
- Include filesystem-root URLs alongside checkout-root controls. Independent
  review caught an intermediate helper that changed an absolute root to a
  relative directory. Its regression failed before the guard correction.
- Retain JavaScript and TypeScript variants, source replacements, wildcards and
  transitive forbidden-import controls in the focused runtime suites.

## 2026-12-21 — aliases and physical paths need validation before traversal

- Package imports were classified as external names. Resolve each selected map
  from its declaring package and retain ordinary role checks on mapped targets.
- Local package targets use URL encoding. Validate the pathname once, reject
  separator and NUL escapes, and keep original aliases in stable diagnostics.
- Disposable links exposed forbidden source reads and skipped discovery through
  a linked checkout root. Check canonical checkout and source ownership before
  content reads, including cache hits, and resolve physical declaring edges.
- Independent review showed that depth limits leave distinct branches unbounded.
  Share operation and character limits and check substitution size before
  allocation. Validate selected numeric conditions before flattening. Keep
  unselected and shadowed maps outside that validation.
- Scoped generation restored three checker instrumentation spans and four
  existing Gate spans. Review generated package shards for inherited drift.
- Compiler checks caught an implicit return, finite-number requirements and
  test effect sequencing. Check source and tests before the full runtime proof.
