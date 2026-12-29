---
title: "One small oxlint rule replaces the schema-first checkers"
date: 2026-12-25
lane: "goals/great-deletion-p7-schema-lint"
reversal: "Revert the pull request that deleted the checkers; the inventory and the policy file come back with it"
---

Question: a 5,300-line checker enforces the rule that data models are written as schemas first, with a list of 127
entries that are all accepted exceptions. May one small rule replace it?

Benjamin's answer on 2026-12-25: "Small rule (Recommended)". It refuses an exported plain type for data in the domain
packages. The rule itself stays in the instructions. On the same day he answered "Replace all (Recommended)" for the
home-made code style checkers, which covers the tooling variant.

This amends the rule "every check still runs before merge at the same depth"
(`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for these two checkers only: `lint schema-first`
and `lint tooling-schema-first`.

The job Lint Policy proves what is left. Its oxlint step runs `beep/no-exported-data-type-in-domain`, which refuses an
exported interface or object type under the source folder of every domain package. It has no list of exceptions. Like the
old checker it allows a type that shares its name with an exported schema, and a shape whose members are all functions.

The rule reads syntax only. It does not see data written as an array, `Record`, `Partial`, `Pick`, a mapped or conditional
type, a generic with a default, a plain class, or an interface inside an exported namespace.

No longer refused before merge:

- an exported plain data type outside the domain packages;
- a plain data model written as `S.Class`, and a redundant `as const` inside `LiteralKit`;
- `object-struct-schema`: a top-level exported schema that is a bare `S.Struct` instead of a branded `S.Opaque` over it;
- `SFV4-fn-schema`: an inline object type as a parameter or return type of an exported, non-generic function, in a `.ts`
  file that already builds schemas;
- `SFV4-codec-static`: a new use of `withCodecStatics`, or of `withStatics` to attach a schema codec function (decode,
  encode, `is`, `asserts`, `toEquivalence`) to the schema;
- `SFV4-opaque-wrapper`: a new use of the `Defect` or `OpaqueUnknown` wrapper from `@beep/schema` instead of `S.Defect` or
  `S.Unknown`;
- the other pattern cards of the old checker: hand-written guards, normalization, null returns, Option spreads, wrappers
  around upstream defaults, broad number and string domains, unused static helpers, missing arbitrary tests, equivalence
  overrides, codecs at boundaries and defaults outside the schema;
- in the tooling packages: file names, exported interfaces, `Data.taggedEnum`, service identifiers and annotations, and
  native runtime calls in four files. No job ran that checker.

Still refused elsewhere: a schema class without a brand, `JSON.parse` and `S.Number`, by the Effect diagnostics in Check.
