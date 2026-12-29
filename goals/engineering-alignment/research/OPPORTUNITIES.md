# Opportunities

## 2026-12-29 · Workspace fixtures without process-wide changes

The first boundary fixture passed alone. Package verification then failed in
`vitest-isolation-census.test.ts` because `withTempWorkingDirectory` changes
the process working directory. The renderer accepts an explicit root, so the
fixture now uses a scoped temporary directory and absolute file paths. Both
suites passed together. Show this pattern alongside the working-directory
helper so new tests reserve process isolation for commands that need it.

## 2026-12-29 · `S.is` on a transformation tests the decoded side

The Alchemy check used `S.is(RegistryAddress)` to recognise build addresses
in `bun.lock`. `RegistryAddress` decodes a string to a struct, so the guard
tested the struct side and reported every valid address as "not a build
address". Only the fixture tests caught it, because the type check passes.
Decoding with `S.decodeUnknownOption` fixed it. A lint hint on `S.is` applied
to a schema whose encoded and decoded types differ would have caught it.

## 2026-12-29 · Bun keeps a stale hash for a local archive

A probe rebuilt a `file:` override's archive under the same path. Both
`bun install` and `bun install --frozen-lockfile` reported no changes and
kept the old `sha512` in `bun.lock`. A vendored archive changed in place
would install unnoticed. The vendor repin now writes each hash and the check
compares it. Any other `file:` archive in the repository has the same gap.
