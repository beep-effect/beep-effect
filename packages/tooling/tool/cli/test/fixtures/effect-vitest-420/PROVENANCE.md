# Effect Vitest 4.2.0 fixture

Source: Effect tag `@effect/vitest@4.2.0`, commit
`b16fde22dd9ade441a56c0b05006b171cf3a31a8` (the same commit as `effect@4.2.0`).

Compared all nine files named in `standards/effect-vitest.primitives.jsonc`
against tag `@effect/vitest@4.1.7`
(`a941c311b27b97c58ab30cfa0eb8774f2da1baa8`) in the local Effect reference
checkout. Five are byte-identical between the tags (`Arbitrary.ts`,
`Logger.ts`, the package README, `index.ts` and `utils.ts`), so their source
anchors, excerpts, full-file hashes, and public API examples remain valid at
4.2.0.

Three changed files keep every anchored declaration byte-identical; the anchors
only moved lines:

- `packages/effect/src/Effect.ts`: upstream added `Effect.withSupervisor`, a
  `blockedOn` option on `Effect.callback`, and a `captureStackTrace` option on
  the traced `Effect.fn` forms (documented in the shared `fn` prose). The
  `Effect.fnUntraced` declaration and its `fn.Untraced` type are unchanged.
- `packages/effect/src/Layer.ts`: `forkMemoMapUnsafe`, `forkMemoMap` and
  `CurrentMemoMap.forkOrCreate` take a `fresh` option listing layers the child
  memo map builds again instead of reading from the parent.
- `packages/effect/src/testing/TestClock.ts`: the clock gains `stateUnsafe()`
  (current time and pending sleeps), and its warning timer runs without the
  test's `Supervisor`.

`packages/vitest/src/internal/internal.ts` changed (Effect #11308): unnamed
`it.layer` blocks ignored their `timeout`, and nested blocks rebuilt or
released early the layer of an enclosing block. Two anchors changed:

- `internal.runTest.abort-finalizers` keeps its lines and code; only the
  comment on the already-aborted branch now says Vitest reused an aborted
  signal across timeout retries only before 5.1.1.
- `internal.layer.fixture-hooks` (`makeLayer`, now lines 314-485) was
  rewritten. Anonymous blocks acquire their layer through an `aroundEach` hook,
  within the block timeout, filtered to their own tests and the tests of suites
  nested in them, instead of a filtered `beforeEach`. They release after the
  last test only when the block holds tests alone and none retries or repeats;
  otherwise `afterAll` releases. A named block nested in an anonymous or
  per-test block acquires through `aroundEach` instead of `beforeAll`. A shared
  block memoizes its layer (`Layer.fromBuildMemo`), so nested blocks reuse its
  services, which stay open until every block has closed.

The graph's `layer`, `it.layer`, `it.layer` (non-live) and
`layer.option.timeout` gotchas and the two internal anchors' `runTest` gotcha
were rewritten to match. The charter's full-file hashes for the four changed
files, the eight moved anchors in `Effect.ts`, `Layer.ts` and `TestClock.ts`,
and the two `internal.ts` excerpts were updated.

The package release changes `packages/vitest/CHANGELOG.md`,
`packages/vitest/package.json` (version and Effect dependency metadata),
`internal.ts`, and its tests. The primitive graph tests independently check the
110 source anchors and compile the examples against the installed package. The
fixtures retain the source license.
