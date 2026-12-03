# Effect Vitest 4.1.7 fixture

Source: Effect tag `@effect/vitest@4.1.7`, commit
`a941c311b27b97c58ab30cfa0eb8774f2da1baa8`.

Compared all nine files named in `standards/effect-vitest.primitives.jsonc`
against tag `@effect/vitest@4.1.5`
(`e3aca1f1484e623cee09b7f3fa18d6ff5d66c0e8`) in the local Effect reference
checkout. Seven are byte-identical between the tags, so their source anchors,
excerpts, full-file hashes, and public API examples remain valid at 4.1.7.

`packages/effect/src/Effect.ts` changed: upstream gave `Effect.catchTag`'s
data-last type parameters defaults, reworked the `Effect.catchReasons`
overloads so only required case keys narrow the `orElse` reason and unhandled
parents stay in the error channel, and documented that `annotateCurrentSpan`
and `currentSpan` ignore an `ExternalSpan` parent.
`packages/effect/src/Logger.ts` changed in documentation only: loggers run
synchronously in the logging fiber, `batched` and `toFile` buffer per log
call, and `tracerLogger` skips logs without a local span. None of these is an
anchored declaration: all seven anchors in these two files are byte-identical
and only moved lines, so the graph's descriptions and gotchas still hold. The
charter's full-file hashes and the seven anchors in these two files were
updated.

The package releases change only `packages/vitest/CHANGELOG.md` and
`packages/vitest/package.json`: version and Effect dependency metadata.
The primitive graph tests independently check the 110 source anchors and compile
the examples against the installed package. The fixtures retain the source
license.
