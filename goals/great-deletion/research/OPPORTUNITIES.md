# Friction Ledger

Receipts recorded while the campaign runs. Each says what got in the way, the
evidence, and what would have prevented it.

## 2026-12-24: the push guard reads text as a command

- Doing: writing lane briefs and packet files from the shell.
- Evidence: the pre-tool guard refused commands whose heredoc body only talked
  about pushing, and any command that mixed those words with command
  substitution.
- Prevention: match the parsed command, not the text of its input. Until then,
  write such files with the editor tool.

## 2026-12-24: package deletion refuses most real packages

- Doing: five trial runs of `beep delete-package`.
- Evidence: all five refused. Most refusals name package paths written into repo
  CLI tables and test fixtures.
- Prevention: derive those tables from the workspace list. The smaller CLI in P7
  should have no such tables.

## From the CI speed goal

The CI speed goal closes and its folder goes. The code these five receipts name is
replaced or deleted in this campaign, so they move here.

## 2026-12-24: reading a red job needs a token that `gh` will not print

- Doing: reading red jobs with `beep ci failures` on a worker.
- Evidence: `gh did not return a gh login token (exit 1)`, while `gh api` works
  in the same shell.
- Prevention: let the command fall back to `gh api`.

## 2026-12-24: hosted CI is the first to find a compile error

- Doing: pushing a review fix on #3877 from a worktree without built packages.
- Evidence: three jobs failed on one `error TS2322` in `LintLaws.command.ts`,
  and three unpublished lanes held 13 more errors. `tsrs -p` on the package
  needs every upstream `dist`.
- Prevention: keep a type check of only the changed files. A throwaway root
  config that extends `tsconfig.json`, names those files, clears `include` and
  `references` and sets `noEmit` reads workspace packages from source. It took
  7 to 17 s per lane on one thread.

## 2026-12-24: two green pull requests turned `main` red together

- Doing: merging #3877 and #3857 on the same day.
- Evidence: one renamed the Repo Sanity options, the other added a test that
  used the old name. Each passed alone, and #3883 had to repair `main`.
- Prevention: repeat that type check against current `main` at the merge gate.

## 2026-12-24: a bad merge subject is only caught after it is pushed

- Doing: merging `main` into two open lanes with a `merge: ...` subject.
- Evidence: Commitlint failed on #3873 and #3878. Pushed history may not be
  rewritten, so #3885 and #3884 had to replace them.
- Prevention: run commitlint over the unpublished commits before a publish.

## 2026-12-24: moving a package between test jobs breaks far-away pins

- Doing: repacking the unit test bins (#3898).
- Evidence: the classifier's pinned rows name each bin, so 31 rows and a digest
  changed, and only hosted Repo Sanity runs that test. A lane that touches the
  bins conflicts there too.
- Prevention: one command that repacks the bins and renews the rows, or a test
  that does not name the bins.
