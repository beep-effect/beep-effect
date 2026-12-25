# @beep/corpus-restore

Command-line tool that preserves a salvaged corpus and restores its mail, recycle-bin surfaces and legacy Word files.

## Surface

- See `src/index.ts` barrel — do not hand-maintain inventory tables here.

## Laws

- Sealed ledgers must stay readable. Do not change a ledger `schemaVersion` string, field name or hash rule;
  `test/restoration-ledger-format.test.ts` pins today's rows.
- Everything `restore-launch` decides stays in `src/CorpusRestore.launcher.ts`. A launch manifest holds the digest of
  that one file, so a rule moved elsewhere is no longer covered by it.
- Keep the order of the launch checks and their exit codes. `test/corpus-restore-launcher.test.ts` pins them.
- Never run `restore-launch` to try it out: each recovery ordinal gets one attempt, and most refusals use it up.
- Tests use made-up data only. Never point a command or a test at a real corpus while working on the code.
- Nothing here imports `@beep/repo-cli`; the repo CLI imports the shared corpus schemas, flags and error from here.
- Root `AGENTS.md` and `standards/ARCHITECTURE.md` govern this package; record only genuinely package-specific deltas here.
- Before handing back a change, run `bun run beep quality package-verify @beep/corpus-restore` from the repository root. Use `--quick` only for a justified lint+check subset; a failure arms the checkout's shared P0 inbox.
