# Effect Vitest 4.2.2 fixture

Source: Effect tag `@effect/vitest@4.2.2`, commit
`41ae3ce37fa43400c9ec758dfaaaa07ee7708e82` (the same commit as `effect@4.2.2`).

Compared all nine files named in `standards/effect-vitest.primitives.jsonc`
against tag `@effect/vitest@4.2.1`
(`97bb35b0d030a3423dd7ddb3517adfe7a1e4592b`) in the local Effect reference
checkout. Six are byte-identical between the tags (`Arbitrary.ts`,
`Logger.ts`, `testing/TestClock.ts`, the package README, `index.ts` and
`utils.ts`), so their source anchors, excerpts, full-file hashes and public API
examples remain valid at 4.2.2.

`packages/effect/src/Effect.ts` and `packages/effect/src/Layer.ts` changed
outside the anchored declarations and above none of them, so their anchors and
excerpts are unchanged and only the charter's full-file hashes were updated.

`packages/vitest/src/internal/internal.ts` changed how failures are reported
(Effect #11965): every failure of a test reaches Vitest, including finalizer
failures after a timeout. All four internal anchors moved. `settleOnAbort`
became `settle`, the hooks and the layer block report through the new helpers,
and the `makeProp` excerpt is byte-identical. The graph's abort gotchas follow
the new behaviour.

The primitive graph tests independently check the 110 source anchors and
compile the examples against the installed package. The fixtures retain the
source license.
