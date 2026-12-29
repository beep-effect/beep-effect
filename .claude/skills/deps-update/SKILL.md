---
name: deps-update
description: Run the beep-effect dependency refresh in a dated worktree, repin the vendored Alchemy to upstream main, reconcile patches, prove build, lint and check, and own the PR through merge.
disable-model-invocation: true
---

# Dependency update

Every run moves two things in one pull request, each in its own commit: [the catalog](#refresh-and-reconcile), then [the vendored Alchemy](#repin-alchemy). `bun deps:update` never moves Alchemy, so a run without the repin step is not finished.

On `/deps-update`, create the update lane immediately. Run the workflow yourself through the verified GitHub merge. Keep a short log outside the worktree of commands, errors, compatibility decisions and proof so it survives retirement.

## Create the dated lane

In a T3 thread that already has its own worktree and branch, use them: skip this section and leave the worktree's removal to T3.

From the owning checkout, use the local date and the sibling worktree root. Check the exact branch, path, registered worktrees, remote branch and open PRs for a same-day collision before creation.

```sh
repo=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
day=$(date +%m-%d-%y)
branch="@chore/deps-update-$day"
lane="${repo}-worktrees/deps-update-$day"
git fetch origin main:refs/remotes/origin/main &&
  git worktree add --no-track -b "$branch" "$lane" origin/main &&
  cd "$lane"
```

If this invocation already owns a live lane, resume it. Preserve another owner's work. For a completed same-day run, verify the previous PR merged, the local branch is unused and its remote branch is gone. Preserve its tip under a unique archive ref before reusing the exact name. Use a free worktree path. On a collision with live work, coordinate ownership before proceeding.

## Refresh and reconcile

Run these commands in the new lane, stopping at the first failure.

```sh
bun install --frozen-lockfile &&
  bun deps:update
```

Inspect the entire diff. Syncpack updates the catalog. `deps:update` then runs `beep version-sync --write`, which rewrites the versions written in more than one place, such as the Turbo schema and the Effect source commit. It does not look for newer Bun, Node or container image releases. It also moves a `tsrs` that the catalog `@effect/tsgo` cannot patch back to a version it supports. Read the decision file of each held name (`bun run beep decisions for syncpack.config.ts`) and end the holds whose exit condition is met. Then run `bun install` to resolve the new lockfile. Read install and prepare errors before retrying.

- Compare every `patchedDependencies` entry and file in `patches/` with the actual packages and versions resolved in `bun.lock`, including nested versions. Read each patch's intent. For a removed dependency, verify there are no remaining consumers. For an upstream fix, test the formerly patched behavior on the unpatched new release. Remove obsolete entries and their unreferenced files together, regenerate the lock, run a frozen install, and rerun the focused regression checks.
- If an upstream package still needs the fix, port the patch to the new version and verify it. A failed hunk alone says nothing about whether the behavior was fixed. If the new release is incompatible, keep the compatible cohort and required patches, prove what still works, and explain the exception in the PR.
- For compiler changes, follow [the TypeScript toolchain runbook](../../../docs/runbooks/typescript-toolchain.md). Inspect the new platform package's upstream.json, pair the supported tsrs release with Effect TSGo, and verify the patched binary identity. Build before regenerating the compiler census when its stamp changes.
- Check the Node version required by the coverage runner through `bun run node --version`. On the workstation the vite-plus Bun shim can select a different Node than the shell. Put the actual mise Bun and required Node installation directories first on PATH and repeat that probe before final-check.

Commit the reviewed catalog update before the repin. The repin refuses uncommitted changes to `package.json`, `bun.lock`, a workspace manifest, `vendor/alchemy/` or `patches/`, because it may have to put those files back. Skip this commit if nothing moved.

## Repin Alchemy

Run this in every update, also when the catalog had none. The merge deploys the stacks, so first [plan each of them](../../../docs/runbooks/alchemy-infra.md#plans-before-a-repin-merges) on the current pin and keep the logs. Then repin.

```sh
bun run beep vendor alchemy repin main --install
```

It prints the upstream compare page. Read what changed, above all the commits marked breaking. If the pin is already the head of upstream `main`, the command changes nothing: say so in the PR body and go on.

- **"no build of commit …".** A new upstream commit has no preview build until its `Package Preview` run ends, about 25 minutes after the push. Read it with `gh run list --repo alchemy-run/alchemy --branch main`. Wait while it runs. If it failed, repin the newest commit after the current pin that has a build, by its hash.
- **Any other failure** puts every file back. Fix the cause and run it again.

Then do what the tool leaves to you ([runbook](../../../docs/runbooks/alchemy-infra.md#pins-and-patches)):

1. For each Alchemy entry in `patchedDependencies`, check whether the new build ships the fix. Drop the patch only if its regression test passes without it. Otherwise rename the archive in the `governs` line of its decision.
2. Compare `STATE_STORE_FORMAT` in `node_modules/alchemy/src/State/StoreFormat.ts` with the format the runbook names. A higher one needs the runbook's preparation, and Benjamin's yes before the merge.
3. Run `bun run config-sync`, `bun run lint:holds`, `bun run lint:decisions` and `bun run config-sync:check`.
4. Run the tests of every workspace that uses Alchemy, not only the type checks, and the model proofs in `packages/review/domain`. A repin affects every model. A missing or inconclusive proof holds the merge.
5. Commit the repin on its own.

When a check fails, decide first whose fault it is. Adapt Beep's code to an intended upstream change. If that is a large port, ask Benjamin whether to ship the catalog now and the repin in the next pull request. If the build itself is wrong, try the commits between it and the current pin, newest first, and keep the first that passes. If none passes, keep the current pin, and never move to an older one. Name the refused commits and their failing output in the PR body.

Then plan every stack again on the new pin, compare the archives of the packages that deploy, and read in the runbook whether you may merge or must ask Benjamin.

## Prove the update

```sh
bun run build &&
  bun run lint &&
  bun run check
```

Require successful full runs of all three commands. If workstation contention interrupts a full run at ten minutes, retain passing package results and retry the outstanding root command when capacity returns. If a run could not finish, say so in the PR body and read the hosted Lint or Heavy / Check result. Read the failing step, fix compatibility at its source, and rerun affected gates on the final changes. Root lint continues into repository policy after package lint. In the first run, its deprecated-API sweep caught Storybook's old Vite WebSocket settings. Format touched files with the repository formatter and run package verification for changed workspaces. Inspect the final diff, including both manifests and lockfiles. Finish with `bun run beep vendor alchemy check --install` on the final lockfile. If neither the catalog nor Alchemy has an update, report the checks and retire the empty lane without creating an empty PR.

## Publish, monitor and merge

Follow [the yeet skill](../yeet/SKILL.md): commit with a conventional subject, `bun run beep push`, `bun run beep pr open`. Open it with `--hold`, and take the label off when the runbook lets you merge or Benjamin has agreed. Name compatible pins, patch decisions and verification in the PR body. Give Alchemy its own part: the old and new commit, the compare link, the store format, each patch kept or dropped, the proofs, and the plan of each stack.

Watch the pull request. Read each red job, answer the review threads, put the fixes of a round in one push, and merge a conflicting base into the lane. Repeat until nothing holds it.

Run `bun run beep pr merge <pr> --head <full sha>`. Verify GitHub reports MERGED and record the merge commit. The `bun.lock` change starts every armed Alchemy deploy workflow: check that each one succeeds. Remove the lane as the yeet skill says under "After the merge". If it reports a holder, identify the process, release only your own finished work and retry. Report the PR, merge commit, checks and any retained pins or patches.
