# Opportunities and friction

Receipts recorded as they happened. Paths use `~` for the home directory.

## 2026-11-13: no run recipe in the first probe's packet

- Doing: P0, reusing the first probe's staging, preflight and eval commands.
- Evidence: neither `goals/skill-effect-probe/PLAN.md` nor the pilot
  READMEs record the `probe stage`, `probe preflight` or `claude plugin eval`
  argv. The archive and known-good solutions were found by searching
  `~/.cache/beep/skill-effect-probe/`; the eval flags were rebuilt from
  `claude plugin eval --help` and the pilot's result JSON.
- Prevention: each run receipt records the exact commands, with cache paths
  written relative to `~/.cache/beep/<goal>/`. This packet's receipts do.

## 2026-11-13: an Effect CLI boolean flag without a default is required

- Doing: P1, adding `--pilot` to `probe report`.
- Evidence: without `Flag.withDefault(false)`, every call that omitted
  `--pilot` printed the help text (`effect/cli/CliError/ShowHelp`). The
  manual run passed `--pilot`, so only the command test caught it.
- Prevention: the new command test calls the route without the flag; a
  lint for `Flag.Boolean` without a default would catch it earlier.

## 2026-12-23: user settings override TMPDIR inside the eval harness

- Doing: P2, moving the kept run directories under `~/.cache/beep`.
- Evidence: the user-level Claude settings set `env.TMPDIR`, and that value
  replaced the exported one, so the first rehearsal kept its directories
  elsewhere.
- Prevention: export `CLAUDE_CONFIG_DIR` to a lane directory next to
  `TMPDIR`, and check the location with one run before the scored run. The
  scored-run receipt records both.

## 2026-12-23: known-good solutions lived only in a cache

- Doing: P2, rerunning preflight.
- Evidence: the November known-good solutions were no longer in
  `~/.cache/beep`. They were rebuilt from the November session and checked
  against the SHA-256 values in `history/preflight.json`.
- Prevention: the recorded hashes made the rebuild provable. Store the
  solutions beside the fixtures in the goals archive, so the next probe does
  not depend on a cache.
