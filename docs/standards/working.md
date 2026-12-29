# Working in this repository

## Before an edit

Read the [agent guide](../../AGENTS.md) and the owning package README.
Run `bun run beep decisions for <path>` for files in packages with decisions.
Read the rule and its enforcement test before proposing a reversal.

Use the thread's checkout. Check the branch, base and dirty paths before
changing files. Preserve unrelated changes and other sessions' checkouts.
T3 manages its own worktrees. Keep other lanes in the sibling worktrees
directory. Never put a checkout under temporary storage.

In a shared worktree, assign one lane to each file. Never use `git stash`,
`git checkout -- .` or `git reset --hard`. Never switch branches while others
are writing. These operations affect every writer.

After merge, leave T3 worktrees to T3. Retire other lanes from the main checkout
with `bun run beep worktree remove <name> --archive --delete-branch`.
Restore the archive ref into a fresh checkout first. Recover its archived
`.beep` material after manifest validation with
`bun run beep worktree restore-material <archive> <restore-path>`.

Install with `bun install --frozen-lockfile`. A trusted checkout installed
without lifecycle scripts needs `bun run prepare` before checks. The
[toolchain runbook](../runbooks/typescript-toolchain.md) explains the compiler patch.

## Evidence

Reproduce the failure or capture the old result. Add a test that distinguishes
the intended result. For a migration, compare the readers, outputs and error
cases on both revisions. Record the revision, command, measured scope and
anything skipped. Keep inherited failures separate from regressions.

Use the [contribution guide](../../CONTRIBUTING.md) for delivery. The root
agent guide governs routing, review, the merge gate and cleanup.

## Public and private material

Commit authored documentation and synthetic fixtures only. Keep client data,
mail, credentials, local paths and private working notes out of this tree.
Redact evidence before quoting it. Never commit `docs/_internal/`.

Durable memory lives in files and repository documentation. Adding a shared
memory service or another code index requires a new architecture decision.
Record its scope and reversal before changing this rule.
