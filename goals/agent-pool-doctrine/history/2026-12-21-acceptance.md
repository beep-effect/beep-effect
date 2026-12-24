# Agent pool acceptance review, December 21, 2026

The admission change merged in #1162. The latest routing change merged
in #3775. This review checked their state at `664f7c6feb`. It used no new
provider calls and made no changes to installed instructions.

## Repository and historical proof

- The [agent guide](../../../AGENTS.md#volume-pools) lists the R16 order,
  worker and review bindings, and D11 protections. The
  [runbook](../../../docs/runbooks/agent-pools.md) contains the Codex meter,
  Cursor recipe and transcript queries, bucket and price table, hook gaps,
  sandbox constraints, failure cases and sources.
- The Cursor policy still denies git, sudo and pkexec. The before-shell
  hook fails closed. The [admission run](2026-09-16-admission-proof.md)
  recorded zero git commands and 16 live pulse rows, split evenly between
  pre- and post-tool events. See the [denial cases](2026-09-16-deny-shell-proof.md)
  for the second check on compound commands.
- The [workstation record](2026-11-29-asking-benjamin.md) covers the five
  installed copies, Junie mirror order and the live Codex dialog. The
  [R16 record](2026-12-16-neon-astra.md) reports a clean models check on
  December 18, after the [R15 revision](2026-12-04-agent-standing-authority.md).
  The R14 record does not establish a full interactive Stop-hook cycle
  or browser paste. Neither is a Cursor admission test.

## Installed instruction evidence

The [R15 pull request](https://github.com/beep-effect/beep-effect/pull/3738)
reported a match for all six Asking Benjamin projections, including the five
workstation files. It recorded eight unrelated model findings. The
[R16 update](https://github.com/beep-effect/beep-effect/pull/3775) later
reported zero drift after workstation adoption.

The canonical source has the same Git blob
`86ac52770ee8675569df8478aa2207ed932ae357` at the R15 merge, the R16
merge and the current main revision `2576aa6fc0`. A byte comparison found
the complete marked block exactly once in the repository guide at each
revision. The workstation checks therefore apply to the same source as
this review. They establish parity at adoption. They cannot detect edits
made to home files since the last workstation check.

## Fresh checks

`bun run beep quality package-verify @beep/repo-ai-metrics --quick` passed
lint and type checking. The hook writer suite passed all 110 tests,
including decoding a Cursor pre-tool event and checking the permission
reply. The seven CLI suites for asking, initialization, check, apply,
apply-command, locators and manifest configuration passed all 140 tests.
`bun run beep explore atlas --check` found current projections.

Two offline runs separate the repository from home state.

1. With a new temporary home and its own manifest, run `beep models init`
   and `beep models check` with the same `--home`, `--repo`, `--manifest`
   and `--offline` arguments. The bundled seed produced zero findings.
   Only the repo instruction target was present.
2. In the temporary home, give each of the five instruction files a
   stale marked block and surrounding text. Put the Junie
   mirror marker and a local section after its block. Use a fixture repo
   containing the canonical source and an unchanged copy of the guide.
   Run `beep models apply --target asking-benjamin` with the same explicit
   paths first in preview, then with `--write`, then with `--check`.
   Preview left the files intact. All five files matched the expected
   bytes after replacement, including their prefixes, suffixes and the
   Junie mirror. The guide was unchanged. All six checks reported no
   further change.

## Worker limits

The worker's existing manifest produced 15 findings, including three
missing home instruction locations. A dry run of the group refused
because the Junie file lacked the mirror marker. The worker has a
different home from the workstation that supplied the December 18
receipt. Passing the fixture check does not establish installed parity
on this worker. No files in the live home were replaced.

The picker remains paused by the
November 13 decision in #3220. Its earlier dependency on admission has
been met. The [source exploration](https://github.com/beep-effect/beep-effect-goals-archive/tree/main/explorations/cursor-agent-pool)
has been archived since November 9. Its generated stub points to the
archive, and the Atlas is current.
