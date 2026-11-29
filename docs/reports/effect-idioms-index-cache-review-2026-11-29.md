# Cache baseline review: the generated idiom indexes and the lockfile as repo-cli test inputs

Dated 2026-11-29. Lane `feat/repo-cli-effect-idioms-index` (PR 1 of the effect idioms tool). This
is the review basis for re-recording the cache baseline of the root subject and `@beep/repo-cli`.

## What changed

Two repo-cli tests compare a committed generated index with what the installed packages would
generate: `schema-idioms-index.test.ts` and `effect-idioms-index.test.ts`. Neither the committed
index nor the lockfile was an input of the repo-cli test tasks, so a change to only those files
left the test hash unchanged and hosted CI could reuse a result that no longer held.
`@beep/repo-cli` now declares three inputs on `test`, `test:property` and `coverage`:

| Input added | Read by |
| --- | --- |
| `.claude/skills/schema-first-development/references/schema-index/**` | `schema-idioms-index.test.ts`, `schema-idioms-command.test.ts` |
| `.claude/skills/effect-first-development/references/module-index/**` | `effect-idioms-index.test.ts`, `effect-idioms-command.test.ts` |
| `bun.lock` | `effect-idioms-index.test.ts` indexes every installed `@effect/*` catalog package and the installed `effect` |

`bun.lock` stands in for the root `package.json` catalog. The root configuration excludes
`package.json` from every task (`!package.json` in the global inputs), and a task-level
`$TURBO_ROOT$/package.json` input does not re-include it: a `turbo run test --dry=json` probe
lists `bun.lock` among the repo-cli test inputs and does not list the root `package.json`. The
lockfile records the catalog in its `catalog` section and the installed version of every
package, so it changes with the catalog once `bun install` has run. A catalog edit that has not
been installed leaves `bun.lock` unchanged, and a cached drift test can then pass against the
stale index. Such a head cannot be committed or merged: the Yeet clean-HEAD preflight and CI
both run `bun install --frozen-lockfile`, which rejects a `package.json` that disagrees with
`bun.lock`.

The root subject `//` records the digest of every per-package `turbo.json`, so it is re-recorded
for the changed file.

## What did not change

No task gained or lost an output. No environment entry, pass-through variable, dependency edge
or cache flag changed. The override starts from `$TURBO_EXTENDS$`, so the root inputs stay in
force.

## Effect on cached results

The new inputs change the `test`, `test:property` and `coverage` hashes of `@beep/repo-cli`, so
its cached results are not reused across this change. A lockfile change now also reruns the
repo-cli tests. That is the intent: an Effect bump or an edit to a committed index reruns, and
under `--affected` selects, the tests that compare the index with the installed packages.
