# App declaration check cache input review

Date: 2026-11-29. Lane: `app-decl-check` (branch `feat/app-declaration-emit-check`).

## What changed

Bundler apps now lead their generated `check` script with the declaration program
(`tsrs -p tsconfig.json --noEmit false --emitDeclarationOnly … --outDir node_modules/.cache/beep-declaration-check`)
instead of `tsrs -p tsconfig.check.json`. `bun run beep lint package-scripts --write` rewrote the
`check` and `beep:check` scripts of the nineteen app manifests below. Four of them (`@beep/api-docs`,
`@beep/ciops`, `@beep/lejeune-bolt-workbench`, `@beep/semantica`) also gained the generated
`doctest` and `beep:doctest` scripts, because their exported JSDoc examples now run.

The cache census hashes a manifest's whole scripts block into each task's `commandDigest`. Editing
one script therefore moves the digest of every task in the workspace. `bun run beep cache audit`
reports 131 `configuration-drift` findings (every cached task of the nineteen apps) and four
`unreviewed-expansion` findings (the four new `doctest` tasks).

## Review

A node-by-node comparison of the committed baseline with the current census shows identical
`command`, effective configuration (`inputs`, `outputs`, `dependsOn`, `env`, `passThroughEnv`,
`cache`) and dependency lists for every previously recorded task of the nineteen apps. Only
`commandDigest` differs. The declaration output directory sits under the package's `node_modules/`,
which every task's inputs exclude (`!**/node_modules/**` or the gitignore-aware default) and no task
declares as an output. A Turbo dry run after `beep:check` on `@beep/todox` hashes none of the
emitted files into `build`, `check`, `doctest`, `lint`, `lint:deprecated-apis`, `lint:jsdoc`,
`lint:laws`, `test` or `transit`.

The four new `doctest` tasks carry the generated per-package Turbo configuration that every other
doctest-bearing workspace uses. They declare no output, environment variable or passthrough beyond
the generated shape.

All nineteen subjects are re-recorded on the live `.bun-version` profile, under the existing epoch
and lint scope. The root subject has no projection change. The record grants no qualification and
adds no exception row.

## Subjects

`@beep/api-docs`, `@beep/beep-effect-web`, `@beep/ciops`, `@beep/docket-intake`,
`@beep/lane-cockpit`, `@beep/lejeune-bolt-workbench`, `@beep/oip-web`,
`@beep/practice-claude-mod`, `@beep/practice-identify`, `@beep/practice-m365-contacts`,
`@beep/practice-mail-tagging`, `@beep/practice-review-hub`, `@beep/practice-setup`,
`@beep/professional-desktop`, `@beep/semantica`, `@beep/social-mapper`, `@beep/storybook`,
`@beep/todox`, `@beep/trustgraph-workbench`.
