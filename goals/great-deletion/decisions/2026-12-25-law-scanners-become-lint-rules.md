---
title: "Plain lint rules take the place of the code law scanners"
date: 2026-12-25
lane: "goals/great-deletion-p7-laws-to-rules"
reversal: "Revert the pull request that adds this file; the scanners, their Turbo tasks, tests and allowlist come back with it"
---

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace the home-made style checkers although they cannot take over everything. It named as lost, among others: "import rules inside examples in documentation; the bans on `typeof` and `switch`" and "small checks on Markdown code blocks, opaque types, tracked shell scripts and compiler settings".

Benjamin's answer: "Replace all (Recommended)". The option read: "Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes the rule "every check still runs before merge at the same depth" (`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for the commands below only.

Commands that end:

- `laws effect-imports`, `laws effect-fn`, `laws native-runtime`, `laws terse-effect`, `laws allowlist-check`, `laws tracked-shell-allowlist`, `laws no-tracked-python`;
- `lint deprecated-apis`, `lint circular`, `lint jsdoc`, `lint opaque-roundtrips`, `laws markdown-fences`, and the scanner of package test imports;
- `quality tsgo-rules`.

What the Lint Policy job still refuses:

- through `lint:oxlint` and the root `.oxlintrc.json`: the root and folder barrels of `effect`, relative imports of package source in package tests, a function that returns `Effect.gen`, and native collections, errors and Object, Array and Date helpers in production source;
- through direct oxlint scripts: deprecated APIs (`lint:deprecated-apis`), import cycles (`lint:circular`), exports without JSDoc (`lint:jsdoc`);
- through `git ls-files`: tracked Python (`lint:no-tracked-python`), also when only documentation changes.

Scripts under `.claude` and generated files keep the import rules only; the last override of `.oxlintrc.json` switches the others off there. Package scripts get every rule.

The required Check job refuses `new Date()` (`globalDate`) and part of the Effect.fn law (`effectFnOpportunity`).

What nothing refuses any more, as the question said:

- barrel and test imports in JSDoc and Markdown examples, and Markdown code blocks that do not compile;
- `typeof` and `switch`;
- opaque type round trips, and shell scripts missing from the tracked list;
- compiler settings that differ from the root map, and `@effect-diagnostics` directives without an accepted reason.

`laws terse-effect` only gave advice. Its advice ends too.

Four smaller changes that the question did not name:

- `lint:deprecated-apis` stops at the first of its three parts with a finding, so later findings appear on the next run. The proof that the parts cover every file is gone, and so is the fallback to the Go engine.
- `lint:circular` no longer counts the files it read. It still fails when a target holds no source file.
- `lint:no-tracked-python` no longer exempts gitlinks, which makes it stricter.
- `yeet repair` no longer rewrites imports and terse forms by itself.

Kept, because `tsconfig-sync --check` does not refuse the same cases: `lint tsconfig-overlay` and `lint package-test-typecheck`.
