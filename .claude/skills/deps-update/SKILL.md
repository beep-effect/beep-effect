---
name: deps-update
description: Run the beep-effect dependency refresh in a dated worktree, reconcile patches, prove build, lint and check, and own the PR through merge.
disable-model-invocation: true
---

# Dependency update

On `/deps-update`, create the update lane immediately. Run the workflow yourself through the verified GitHub merge. Keep a short log outside the worktree of commands, errors, compatibility decisions and proof so it survives retirement.

## Create the dated lane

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

Inspect the entire diff. Syncpack updates the catalog. `deps:update` then runs `beep version-sync --write`, which rewrites the versions written in more than one place, such as the Biome and Turbo schemas and the Effect source commit. It does not look for newer Bun, Node or container image releases. It also moves a `tsrs` that the catalog `@effect/tsgo` cannot patch back to a version it supports. Read the decision file of each held name (`bun run beep decisions for syncpack.config.ts`) and end the holds whose exit condition is met. Then run `bun install` to resolve the new lockfile. Read install and prepare errors before retrying.

- Compare every `patchedDependencies` entry and file in `patches/` with the actual packages and versions resolved in `bun.lock`, including nested versions. Read each patch's intent. For a removed dependency, verify there are no remaining consumers. For an upstream fix, test the formerly patched behavior on the unpatched new release. Remove obsolete entries and their unreferenced files together, regenerate the lock, run a frozen install, and rerun the focused regression checks.
- If an upstream package still needs the fix, port the patch to the new version and verify it. A failed hunk alone says nothing about whether the behavior was fixed. If the new release is incompatible, keep the compatible cohort and required patches, prove what still works, and explain the exception in the PR. The first run retained the AWS and domain patches because the proposed Alchemy upgrade had documented integration and transitive dependency failures.
- For compiler changes, follow [the TypeScript toolchain runbook](../../../docs/runbooks/typescript-toolchain.md). Inspect the new platform package's upstream.json, pair the supported tsrs release with Effect TSGo, and verify the patched binary identity. Build before regenerating the compiler census when its stamp changes.
- Check the Node version required by the coverage runner through `bun run node --version`. On the workstation the vite-plus Bun shim can select a different Node than the shell. Put the actual mise Bun and required Node installation directories first on PATH and repeat that probe before final-check.

## Prove the update

```sh
bun run build &&
  bun run lint &&
  bun run check
```

Require successful full runs of all three commands. If workstation contention interrupts a full run at ten minutes, retain passing package results and retry the outstanding root command when capacity returns. Build has no final-check skip. For the later affected lint and check replays, record any time-limited skip in the Yeet receipt and verify the corresponding hosted Lint or Heavy / Check result. Read the failing step, fix compatibility at its source, and rerun affected gates on the final changes. Root lint continues into repository policy after package lint. In the first run, its deprecated-API sweep caught Storybook's old Vite WebSocket settings. Format touched files with the repository formatter and run package verification for changed workspaces. Inspect the final diff, including both manifests and lockfiles. If there is genuinely no update, report the checks and retire the empty lane without creating an empty PR.

## Publish, monitor and merge

Use [Yeet](../yeet/SKILL.md). Stage the intended changes and commit with a conventional subject. Run `bun run beep yeet final-check` on that commit and `bun run beep yeet open` on the passing receipt. Include compatible pins, patch decisions and verification in the PR body. Apply the repo's workstation time-limit procedure when it applies and verify the corresponding hosted result.

Wait on the monitor job returned by open with `bun run beep yeet job wait <jobId>`. If open falls back to an attached monitor, keep it running. For an actionable wave, inspect the inbox and failed jobs, address review threads with Yeet, batch fixes into one push, and resume monitoring the new head. Merge a conflicting base into the lane. Repeat until checks pass and Yeet reports `merge-ready: yes`.

Acknowledge the readiness row. Run `bun run beep yeet merge-gate <pr> <verified-head-sha>` for the fresh thread read, elapsed review window and squash merge. Verify GitHub reports MERGED and record the merge commit. Retire the lane with `bun run beep yeet sweep --retire`. If it reports a holder, identify the process, release only your own finished work and retry. Report the PR, merge commit, checks and any retained pins or patches.
