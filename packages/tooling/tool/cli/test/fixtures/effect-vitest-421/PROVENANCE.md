# Effect Vitest 4.2.1 fixture

Source: Effect tag `@effect/vitest@4.2.1`, commit
`97bb35b0d030a3423dd7ddb3517adfe7a1e4592b` (the same commit as `effect@4.2.1`).

Compared all nine files named in `standards/effect-vitest.primitives.jsonc`
against tag `@effect/vitest@4.2.0`
(`b16fde22dd9ade441a56c0b05006b171cf3a31a8`) in the local Effect reference
checkout. Eight are byte-identical between the tags (`Effect.ts`, `Layer.ts`,
`Logger.ts`, `testing/TestClock.ts`, the package README, `index.ts`,
`internal/internal.ts` and `utils.ts`), so their source anchors, excerpts,
full-file hashes and public API examples remain valid at 4.2.1.

`packages/effect/src/Arbitrary.ts` changed only in the JSDoc of
`CheckOptions`: the `size` details now say it is the largest size the runner
requests (default 10), that a multi-run check starts its first run at zero and
its last at `size`, and how retries after rejections pick their size. The
change adds 14 lines above the anchored declarations, so all nine Arbitrary
anchors moved down 14 lines with their excerpts byte-identical. The charter's
full-file hash for `Arbitrary.ts` was updated, and the graph's
`Arbitrary.CheckOptions.option.size` description now follows the new prose.

The primitive graph tests independently check the 110 source anchors and
compile the examples against the installed package. The fixtures retain the
source license.
