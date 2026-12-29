---
title: Oxlint rules replace the home-made schema and test-style checkers
date: 2026-12-25
reversal: Restore `lint schema-first`, `lint tooling-schema-first` and `lint effect-vitest` with their ledgers from the parents of aad8abb53a9 and 5ae7ff199a2.
governs:
  - src/rules/no-exported-data-type-in-domain.ts#isHandWrittenDataType
  - src/rules/no-manual-effect-runtime-in-tests.ts#isInsideTestCallback
enforcedBy: []
---

Benjamin ruled on 2026-12-25 that a few oxlint rules replace the home-made checkers, because nearly every entry in their ledgers was an accepted exception. `beep/no-exported-data-type-in-domain`, `beep/no-manual-effect-runtime-in-tests` and `no-restricted-imports` for `vitest` and `fast-check` stay. The instructions keep the schema rules, so a reviewer still asks for them. Several of the test and command-line rules are written down only here. No tool refuses any more:

Schemas: an exported plain data type outside the domain packages; plain data written as `S.Class`; a bare exported `S.Struct`; an inline object type in the signature of an exported function; new uses of `withCodecStatics`, of `withStatics` for codec functions, and of the `Defect` and `OpaqueUnknown` wrappers; a redundant `as const` inside `LiteralKit`.
Schema patterns: `trim` or a change of case beside a decode call, a null or undefined return type, `R.getSomes` over an object literal, the default wrappers of `SchemaUtils`, `S.NumberFromString` in a field for a count, size, limit, rate or time, a plain string `email` field, a hand-written `equals`, a test file full of codec assertions without a property test, a default object for a parameter such as `options`.
The command-line package (`packages/tooling/tool/cli/src`): file names, exported interfaces, `Data.taggedEnum`, service identifiers and annotations, and native runtime calls in four files. No job ran that checker.
Tests: a layer provided per test, a hand-written resource wrapper, `Effect.scoped` around a whole test body, `Effect.result` where `Effect.exit` fits, hand-written assertions on Option and Result, property assertions that bypass `it.effect.prop`, a TestClock that can stall or that one test moves for others, `it.live` without a reason, the real file system, a hand-made service mock, a retry loop, a resource layer without a hook timeout.

A `*.test.*` or `*.spec.*` file may not call an Effect runner directly; four calls in `apps/oip-web/test/oip-web.test.tsx` are allowed. In other files below a `test` folder the call is refused only inside the callback of `it` or `test`, not in a function that such a callback calls. Neither the old checker nor the new rule sees a runner passed to `pipe` without a call, such as `.pipe(Effect.runPromise)`.
Neither the old checker nor the new rule sees a domain type written as an array, `Record`, `Partial`, `Pick`, a mapped or conditional type, any type with type parameters, a plain class, or an interface in an exported namespace.
The type check still covers part of the test advice, with `strictEffectProvide`, `multipleEffectProvide` and `floatingEffectInVitest`. It also refuses a schema class without a brand, `JSON.parse` and `S.Number`.
Rejected: porting the other rules to oxlint, because their entries were almost all accepted exceptions.
