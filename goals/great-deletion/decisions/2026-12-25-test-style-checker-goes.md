---
title: "The home-made test-style checker goes; two oxlint rules take its place"
date: 2026-12-25
lane: "goals/great-deletion-p7-test-style-lint"
reversal: "Restore `lint effect-vitest`, its two ledgers, its tests and its Turbo tasks from the parent of the commit that adds this file"
---

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace several home-made style checkers although they cannot take over everything. It named "some rules on how Effect tests are written" among what would be lost.

Benjamin's answer: "Replace all (Recommended)". The option read: "The test-style checker alone was started 5,016 times in 30 days, and 223 of its 238 entries are exceptions. Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes the rule "every check still runs before merge at the same depth" (`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for `lint effect-vitest` only.

What the Lint Policy job still refuses, through `lint:oxlint` and the root `.oxlintrc.json`:

- `no-restricted-imports`: a test file or test helper that imports `vitest` (other than `vi`) or `fast-check`. The old rule EV011 refused plain `vitest` only beside Effect code, so this one is wider. `vi` stays allowed because Vitest hoists `vi.mock` and `vi.hoisted` only when `vi` comes from `vitest`.
- `beep/no-manual-effect-runtime-in-tests`: a test that runs an Effect by hand (old rule EV001). It was a warning and is now an error. In a `*.test.*` or `*.spec.*` file it refuses every manual runner, also one imported by name from `effect/Effect`. In any other file below a `test` folder it refuses a runner inside the callback of `it` or `test`, also `it.each`, `it.only` and `it.effect`. A helper there may still run an Effect outside such a callback. It is wider than EV001 in one respect: it also refuses `ManagedRuntime.make`, `runPromiseExit`, `runCallback` and the `*With` runners.

The rule's debt table still admits four runners in `apps/oip-web/test/oip-web.test.tsx`, which the old inventory accepted too.

The Effect diagnostics of the type check still cover part of the layer and scope advice: `strictEffectProvide`, `multipleEffectProvide` and `floatingEffectInVitest`.

What nothing refuses any more:

- a part of EV001, only in files below a `test` folder that are not named `*.test.*` or `*.spec.*`: a runner in a function of the same file that a test callback calls, or that is passed to `it` by name; and a runner in a test registered other than through `it` or `test`, such as the bare `effect`, `live`, `prop` and `layer` exports of `@effect/vitest`, a namespace import (`V.it`), or an `it.layer` callback parameter with another name;
- a layer provided per test (EV002), a hand-written resource wrapper (EV003), `Effect.scoped` around a whole test body (EV004);
- `Effect.result` where `Effect.exit` fits (EV005), hand-written assertions on Option and Result (EV006), property assertions that bypass `it.effect.prop` (EV007);
- a TestClock that can stall (EV008), `it.live` without a reason (EV009), a shared TestClock moved by one test (EV015);
- the real file system in a test (EV010), a hand-made service mock (EV012), a retry loop (EV013), a resource layer without a hook timeout (EV014).

Also gone: the pass over changed test files in `yeet final-check` on a worker, the census and its timings, and the finding counts that `yeet ready` compared after a merge of `main`.

Rejected: porting the other rules to oxlint, because their entries were almost all accepted exceptions.
