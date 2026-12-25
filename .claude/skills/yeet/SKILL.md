---
name: yeet
description: Canonical repo-quality operator workflow for beep-effect. Use when repairing local changes, proving quality, committing, pushing, opening or monitoring a PR, or moving a branch toward mergeable GitHub state with `bun run beep yeet`.
---

# Yeet Quality Path

Use this skill when a user asks to repair, verify, publish, push, open a PR, or
make a branch mergeable in this repository. Yeet is the canonical operator path
for End-to-End Green: deterministic local repair, reviewed commit, cheap-gates
and `final-check` before the push, a PR opened ready for review at
content-final, hosted checks and review as the authoritative proof, review
closeout, and merge readiness.

For multi-session coordination, use [the orchestrate skill](../orchestrate/SKILL.md).
Claude and Codex can both own that role. Its native and enrolled cross-provider
message routes carry briefs and receipts; messages do not grant merge authority
or bypass Yeet's exact-head checks and review window.

## Ground First

1. Inspect the current branch and worktree:

```bash
git status --short --branch
```

```bash
git diff --name-status
```

2. If the checkout is on `main` or another protected/default branch, create a
   feature branch from the intended base before editing or publishing.
2b. Check base freshness before publish:

```bash
git fetch origin main:refs/remotes/origin/main --quiet
```

```bash
git rev-list --count "$(git merge-base HEAD origin/main)"..origin/main
```

   Yeet publish warns whenever the branch is behind `origin/main` and refuses
   when branch files overlap commits landed on the base since the merge-base
   (a conflicted or stale PR is likely). Catch up by merging the base into the
   feature branch — never by rebasing:

```bash
git fetch origin && git merge origin/main
```

   Resolve conflicts, re-run `bun run beep yeet verify`, then publish again.
   A base-conflict P0 inbox row or a merge-gate "sibling #N merged" comment is
   this same merge, now, whatever your brief says about acceptance or merge
   authority (2026-11-05; [`references/merge-loop.md`](references/merge-loop.md#base-conflict-rows-and-packet-siblings)).
   A stack layer (2c) never merges `origin/main`: it merges `origin/<parent-branch>`,
   or adopts GitHub's cascade once the parent merged; the row and comment say which.
   Do not rebase a published branch: rebase implies a force-push, and this
   repository denies `git push --force*`. GitHub squash-merge erases
   feature-branch merge commits at land time anyway. `--allow-stale-base` is
   the explicit override when proceeding despite overlap is intended.
2c. Dependent changes. Fold the change into its open parent when the two
   belong in one review. Otherwise keep the dependent work local until
   the parent lands. Apply just the dependent commits to current
   `origin/main`, verify the diff and publish an ordinary PR on `main`.
   Never merge another unlanded PR's branch into an independent lane.
   If `main` is red, wait for the declared `unblocks-main` PR and merge
   `main` once.

   Do not open a new native-stack layer or target a non-`main` branch: a
   two-week pilot found too few uses to earn the cost. For an existing layer,
   follow [stack recovery](references/stacks.md) and keep the parent's branch
   as its base until GitHub retargets it. Never force-push or rebase a
   published branch.
3. If the worktree contains unrelated changes, stage only the intended files.
   Never publish unrelated paths silently.
4. Check for already-running heavyweight quality commands before starting a
   Yeet lane. Use metadata-only columns (`comm` = executable name) and never the
   full `cmd` column: process arguments routinely contain credentials (git
   `http.extraHeader` bearer tokens, credentialed clone/fetch URLs, API keys),
   and that output would leak into the agent transcript. Summarize matches by
   pid/binary; never copy full command lines verbatim:

```bash
ps -eo pid,ppid,stat,etime,comm | rg 'bun|node|beep|turbo|gh|git' | rg -v 'rg|ps' || true
```

## Canonical Commands

Durable jobs: `--detach` runs `verify`, `publish`, `monitor`, `repair`, and
`closeout` as transient systemd user services that outlive the tool-call cap;
`bun run beep yeet job wait <jobId>` blocks on one and exits 0 green, 1 red,
2 wave, 3 terminated. Flags, exit semantics, and the job journal:
[`references/detached-jobs.md`](references/detached-jobs.md).

- Repair local work:

```bash
bun run beep yeet repair
```

- Prove the branch without committing or pushing:

```bash
bun run beep yeet verify
```

- Run the collected cheap gates without starting heavy build, lint, check, tests, or
  docgen:

```bash
bun run beep yeet verify --tier cheap-gates
```

- Run the targeted review-fix proof while iterating on PR comments:

```bash
bun run beep yeet verify --tier review-fix
```

- Open the PR at content-final (operator 2026-11-13). A PR opens ready for
  review, labelled `ready-for-heavy`, and only on a head with a passing
  `final-check` receipt, so hosted CI never runs on unfinished work and the
  review window starts at the open. Commit, run `bun run beep yeet final-check`
  on that head, then push the committed HEAD and open:

```bash
bun run beep yeet open
```

- Open without a readiness monitor, when an orchestrator watches the PR for
  you. Nothing to cancel afterwards; the PR footer says none was started:

```bash
bun run beep yeet open --no-monitor
```

- Commit reviewed staged changes, run cheap-gates and the head-install
  preflight, and push. On a branch whose PR is
  already open this is the fix-push route, unchanged: it pushes, keeps the
  PR's state and reuses its readiness monitor. With no PR open it opens one
  ready, so it refuses before the push (the commit stays local) when the new
  head has no passing receipt; run `final-check`, then `yeet open`:

```bash
bun run beep yeet publish --message "type(scope): summary"
```

- Open a draft instead, for work that needs a hosted run before it is final.
  A draft needs no receipt and gets the cheap hosted tier only: no
  `ready-for-heavy` label, no heavy runners. `yeet ready` flips it on the
  head's passing receipt and applies the label. `yeet open --draft` is the
  same for a committed head. A stack layer (`--stack-on`) and a worker
  compute profile open a heavy-admitted draft without the flag:

```bash
bun run beep yeet publish --draft --message "type(scope): summary"
```

- Push without opening a pull request (no hosted checks run until one exists):

```bash
bun run beep yeet publish --no-pr --message "type(scope): summary"
```

- Run the full local proof and CI parity before the push (the pre-2026-10-05
  order; use only when a local full proof is explicitly wanted first):

```bash
bun run beep yeet publish --prove-first --message "type(scope): summary"
```

- Before opening the PR, replay the hosted gates the cheap tier skips on the
  committed head. It writes the head-pinned receipt the open and `yeet ready`
  require; skip a gate only with a recorded reason
  (`--skip coverage="<why>"`), which the PR body then names:

```bash
bun run beep yeet final-check
```

- Flip this branch's opt-in draft PR to ready as soon as its content is final:
  no further push planned, a passing `final-check` receipt for the head, every
  review thread answered. The flip applies `ready-for-heavy`, so the heavy
  matrix starts with it; only a required check that is already red holds the
  flip (it refuses and names the blocker; there is no `--force`):

```bash
bun run beep yeet ready
```

  Under S11 (AGENTS.md "Mergeable"), when the refusing red is inherited from
  `main`, call final and attribute each inherited red (repeatable). The flip
  records them in a marked "Inherited reds (S11)" section of the PR body
  first, refuses if that write fails, and still requires every review thread
  to be answered:

```bash
bun run beep yeet ready --inherited "<check name>=<attribution>"
```

- Publish exactly the staged index from a dirty worktree (unstaged/untracked
  residue is parked in a marked stash after the commit, the clean tree is
  proven, and the stash is restored after push; on a restore conflict the stash
  is kept and its marker reported):

```bash
bun run beep yeet publish --staged-only --message "type(scope): summary"
```

- Stay attached to hosted PR checks after the push instead of submitting the
  detached readiness monitor (opt-in; the fleet default is detached):

```bash
bun run beep yeet publish --monitor --message "type(scope): summary"
```

- Reply to and resolve addressed review threads during closeout (explicit
  per-thread flags; closeout never writes without them):

```bash
bun run beep yeet closeout --reply-thread <thread-id> --reply-body "Fixed in <sha>." --resolve-threads <thread-id>[,<thread-id>...]
```

- Retry after a separately verified amend without creating a new commit:

```bash
bun run beep yeet publish --amend --no-edit --reuse-verified
```

- Push a clean base-sync merge onto an already-published branch without a full
  local proof. The first parent must equal the freshly fetched published tip,
  the second must be on the configured base, and the tree must reproduce Git's
  merge result. Cheap gates and the head-install preflight gate the push and a
  normal publish verdict is recorded:

```bash
bun run beep yeet publish --push-only
```

  Unreproducible conflict resolutions or additional edits require the verified
  reuse path below.

- Push an already-verified clean commit without committing or rerunning local
  proof:

```bash
bun run beep yeet publish --push-only --reuse-verified
```

- Monitor hosted PR checks for the current branch:

```bash
bun run beep yeet monitor
```

`yeet monitor` records the current agent and its branch's active packets, then
re-asserts the registry-backed provenance footer once before polling, without
trusting the body's public JSON twin (`references/monitor-and-inbox.md`).

- Keep monitoring across pushes until the PR merges or closes. This announces
  readiness once per head, writes the `pr-merge-ready` inbox row, and keeps
  polling after the announcement:

```bash
bun run beep yeet monitor --until-merged
```

- Reset the clone after a merge (prune refs, fast-forward `main`, delete the
  merged branch locally and remotely, return to `main`, then reinstall when
  `bun.lock` moved). The checkout is moved to `main` only from the merged
  branch itself; a clone standing on any other branch is a live checkout, so
  `end-state` and `lockfile-install` skip with that HEAD named in the plan and
  only the ref-only steps run. Inspect the plan before running it:

```bash
bun run beep yeet sweep --plan
```

```bash
bun run beep yeet sweep
```

- For T3 worktrees, [export attempt journals](references/sweep-retire.md#t3-worktrees)
  and leave removal to T3. Never use `--retire` on a T3 lane.
- From inside a non-T3 linked worktree (a Claude Code `.claude/worktrees/<name>` lane
  or a sibling `-worktrees` lane) the plain sweep only fetch-prunes. `--retire`
  is the post-merge closeout for that case: it archive-retires the worktree,
  deletes the branch, then sweeps the owning clone. It refuses until the PR is
  MERGED and heads this branch, so running it early is safe. Run it from inside
  the lane, as the last command of the session:

```bash
bun run beep yeet sweep --retire --plan
```

```bash
CLONE="$(git rev-parse --path-format=absolute --git-common-dir)/.." && bun run beep yeet sweep --retire && cd "$CLONE"
```

  Holder fences, the Claude Desktop Terminal panel shell, `--lane <path>`,
  running the lane's own CLI from an older clone, and the active-packet
  warning: [`references/sweep-retire.md`](references/sweep-retire.md).

- Post and resolve the drafted review-thread replies for this branch's PR:

```bash
bun run beep yeet reply [--init]
```

- Squash-merge this branch's PR through `PUT pulls/{n}/merge-async` (strict,
  no rules bypass), wait for GitHub's terminal result (a `failed` result
  fails with GitHub's sentence; a pending one is never read as merged),
  confirm `MERGED` through the API, then sweep
  the clone under the current task and `AGENTS.md` authority. Standing own-PR
  authority requires the full merge gate; local-only fences forbid publication
  and merging:

```bash
bun run beep yeet merge
```

- Read the local Yeet operator state before scanning logs. This is local-only
  by default and reads branch/worktree state plus the latest Yeet artifacts:

```bash
bun run beep yeet status
```

```bash
bun run beep yeet status --json
```

- Include live GitHub PR/check/mergeability data only when you need it:

```bash
bun run beep yeet status --remote
```

- Print compact operator summaries for hosted monitor or closeout flows:

```bash
bun run beep yeet monitor --summary
```

```bash
bun run beep yeet closeout --summary --require-review-comments 0
```

- Inspect review threads and review-bot findings for the current branch PR:

```bash
bun run beep yeet closeout --require-review-comments 0
```

  Add `--require-greptile-score 5/5 --require-greptile-issues 0` only when the
  operator asks to wait on Greptile for this PR. Those gates set the closeout
  command's own exit code and print as review-bot advisories in `yeet status`;
  they never hold `merge-ready`.

- Inspect local hardware profile guidance before choosing heavy parallel work:

```bash
bun run beep quality profile detect
```

```bash
bun run beep quality profile config workstation
```

## Gates: cheap-gates before the push, hosted CI after

`yeet publish` gates the push on the collected cheap-gates tier and
the head-install preflight (a frozen-lockfile install of committed `HEAD` in a
temporary worktree); opening a ready PR also needs the head's passing
`final-check` receipt. Lane sets and waves are source-defined; see the detailed
reference below. Hosted CI is the authoritative proof. `bun run beep yeet verify` (full tier) dispatches the hosted lane bodies locally and is on-demand:
run it to reproduce a hosted red, never to unblock a publish.
Package-scoped `turbo run check`, `docgen:local --reuse-proof-manifest`, and the cheap tier
alone are inner-loop tools, not proof. `yeet final-check` is the content-final
gate: the affected replay of Lint Policy, Lint, Check, Docgen, Doctest, Repo
Sanity, Fallow, Coverage, and rewritten test expectations.
Details: [`references/gates-and-proof.md`](references/gates-and-proof.md).

## Mergeable PR Workflow

1. Run `bun run beep yeet repair` when local changes need deterministic fixers,
   docgen, or affected feedback.
2. Stage the reviewed files explicitly.
   If the staged change adds ten or more lines of TypeScript code, start one
   fresh sub-agent with no history on the same subscription. Its whole task is:
   run `bun run beep effect-idioms review` and do what it prints. Read each
   suggestion it returns against your code, take it or leave it, and answer
   each one. If you cannot start a sub-agent, write "Effect not read" in the
   commit message or hand-back.
3. Run `bun run beep yeet status` when you need a compact local readiness
   snapshot before publishing.
4. Commit, run `bun run beep yeet final-check` on the committed head, then
   `bun run beep yeet open`. It pushes, opens the PR **ready for review**
   labelled `ready-for-heavy` (docs-only diffs skip the label), requests the
   reviewer, submits `monitor --until-ready --detach`, prints the PR URL and
   job id, and exits. The review window starts at the open. Without a passing
   receipt for the head it refuses before the push and names the next
   command. `bun run beep yeet publish --message "..."` commits and runs
   cheap-gates first; use it for every fix push to the open PR, where a
   cheap-gates red blocks the push: read the gate line, run `yeet repair`,
   publish again. Pass `--draft` to either command only for work that needs a
   hosted run before it is final.
5. Push budget: one push per fully addressed wave of inbox rows or review
   threads, never per file or per comment. Every push costs a hosted run.
6. Block on the job publish submitted: `bun run beep yeet job wait <jobId>`. The job survives session restarts and
   the ten-minute tool-call cap, but not a reboot: re-submit it after one.
   A required red or a base conflict does not end the monitor: it writes inbox
   rows and keeps polling across your fix pushes, so do not re-submit it after
   a red. A fix `publish` on the same branch reads the job registry and reuses
   the running monitor (it prints the existing job id and `job wait` command
   and records the submit step as skipped); it submits a new job only when no
   `submitted` or `running` monitor follows the PR. `job wait` returns 0 for green (the loop ended `ready`), 2 for a wave
   (new P0 rows or P1 thread and comment rows on this PR, or a required red
   that came back red on a rerun: read the gate line, act on the rows, publish
   any fix, then re-run `bun run beep yeet job wait <jobId>` on the same job),
   1 for red (`settle-timeout`, `closed`, or a spent poll-error budget), and 3
   for a terminated job. When the user manager is unreachable, run
   `bun run beep yeet monitor --until-ready` attached instead: it has no job,
   so it ends itself with exit 2 on a wave (rows already in the inbox when it
   started end it only when a rerun of their check comes back red); re-run it
   after the fix push. Exit 0 with
   `merge-ready: yes` means the review window has elapsed too: re-read the
   review threads, then merge it yourself (`bun run beep yeet merge`), or
   leave it to the orchestrator session at the gate; the monitor never merges on
   its own.
   On exit 1 or 3, read the summary line, fix the named blocker, publish, and
   re-submit the monitor. The open applies the `ready-for-heavy` label when it
   creates a ready PR, so a code PR is admitted to the heavy matrix from the
   open. A `--draft` PR holds at `heavy-not-admitted` by design until
   `yeet ready` flips it and applies the label; `yeet ready` also repairs a
   ready PR whose label edit failed (see
   [`references/merge-loop.md`](references/merge-loop.md)). Act on unresolved review threads through the reply
   flow while the loop waits. The loop runs read-first closeout automatically
   after the required checks settle. `monitor --summary` remains a one-shot
   compact read.
7. Run `bun run beep yeet closeout --summary --require-review-comments 0`
   to inspect unresolved actionable review threads and review-bot findings.
8. While fixing PR comments, `bun run beep yeet verify --tier review-fix` is
   optional local iteration; the fix wave still publishes through the default
   push-first path.
9. Address failed checks or actionable review comments with follow-up commits
   through the same Yeet publish path.
10. An opt-in draft is flipped at content-final: as soon as no further push is
    planned and `bun run beep yeet final-check` passed on the pushed head, run
    `bun run beep yeet ready`, without waiting for hosted CI. A PR opened
    ready needs no flip. Reviewers start when the PR is ready and take 8–15
    minutes, so the CI run is the review window (review-window ruling,
    2026-10-06). The flip refuses on a missing or red final-check receipt, a
    required check that is already red, or an unanswered thread (a hold thread
    only the PR's author has commented on is a warning). A job that
    ends `ready-pending-flip` (exit 0) means a draft is green on the cheap
    tier: flip it, then the heavy matrix and the full review window still run.
    Mergeable means all of: required checks green; no outstanding review thread —
    unresolved, or resolved by the author with a later human reviewer comment nobody
    answered, outdated threads included until they are explicitly resolved; GitHub
    reports the branch mergeable; and the review window has elapsed — 20 minutes since
    the later of the open (or, for a draft, the last ready-for-review event) and the last
    push to the head, so a fix push restarts it (a proven clean base merge keeps the
    earlier push: [`merge-loop.md`](references/merge-loop.md#ready)). Never flip and merge
    in one step, and re-read the threads right before merging.
    `bun run beep yeet status --remote` prints a `merge-ready:` line that names the first
    failing criterion, with `review window open: N min left` when the window is the last one.
11. After the merge lands, [export journals for T3](references/sweep-retire.md#t3-worktrees)
    and leave its worktrees to T3. Otherwise run `bun run beep yeet sweep` — or, from a lane
    worktree, `bun run beep yeet sweep --retire` — or let
    `monitor --until-merged` run the sweep on merged detection — so the next
    branch does not start from a stale clone and the lane does not linger.
    If the merged change touched a systemd unit renderer, re-render the
    installed units from the swept clone with
    `bun run beep research install-timers --refresh` and/or
    `bun run beep refs install-timer --refresh` (see
    `docs/runbooks/systemd-timers.md`). Do not hand any of this to the operator.

`yeet closeout` is read-first. It classifies review threads and bot findings and
writes Yeet artifacts locally. It posts a Greptile rerun comment only when
`--retrigger-greptile` is explicit, and it does not auto-resolve or auto-reply to
review threads. The default bot lineup is **greptile-only**: the closeout artifact includes durable states for
review threads, Greptile, and hosted-check handoff. CodeRabbit/ChatGPT gates
appear only with explicit opt-in via `--bots greptile,coderabbit,chatgpt`
(CodeRabbit auto-reviews are live on this repo — it posted two summary reviews
on PR #1184 on 2026-09-22 — but its closeout thread gate stays opt-in behind
`--bots`; ChatGPT has no app installed, so its gate reads "unknown" unless
comments exist). Deep review is on-demand:
`/code-review ultra` or an explicit `@codex review` mention.

## Push-First Publish

`yeet publish` is push-first by default:

- Gate before the push: cheap-gates + head-install preflight,
  plus the head's passing `final-check` receipt
  when the push would open a ready PR. `yeet open` pushes the committed HEAD
  with the same PR tail and no cheap gate. Admission or gates waiting ten
  minutes: stop, record each gate that could not run with
  `yeet final-check --skip <gate>=<reason>`, and run `yeet open`.
- After the push: ready PR (REST create; `--body-file <md>` replaces the commit-log
  summary; the body's "Final check" section names the receipt's gates and skips),
  `ready-for-heavy` label (skipped on docs-only diffs, on `--draft` and on PRs that
  already existed), provenance stamp, reviewer request, then
  `monitor --until-ready --detach` is submitted and publish exits with the PR URL
  and job id. `--monitor` stays
  attached. Never `gh pr create` or `gh pr edit --body*` (footer lost): use
  `yeet open`, `--body-file`, or `yeet gh pr body <n> --body-file <md>`.
- `--no-pr` pushes without a PR and warns: `check.yml` runs only on
  `pull_request`, so no hosted checks run until a PR exists.
- `--prove-first` (full proof + CI parity before the push) is the only way to
  put the full proof on the publish path; `--push-only` pushes an
  already-proven commit. Both share the default's open, label and monitor tail.
- `bun run audit:github pre-push` remains the named full local fallback for
  secrets, security, SAST, and any lane that must be proven outside Yeet.

## Ready

`bun run beep yeet ready` flips an opt-in draft at content-final once the head
has a passing `yeet final-check` receipt, no required check is red, and every
thread is answered (one only the PR author's login has commented on, a merge hold or an agent review posted under that login, is a warning here and is caught at the merge gate only), then applies `ready-for-heavy`; refusals name `pr-open`, `no-required-red`, `threads-resolved` or
`final-check`. A main-merge head that only refreshed inventories or packet files carries an
ancestor's receipt (`final <F> #N receipt <R>`); that rule, the reviewer request, the review window: [`references/merge-loop.md`](references/merge-loop.md#ready).

## References

Load these on demand; `SKILL.md` keeps the path, the references keep the depth.

| Read | When |
| --- | --- |
| [`references/detached-jobs.md`](references/detached-jobs.md) | submitting or waiting on a `--detach` job |
| [`references/gates-and-proof.md`](references/gates-and-proof.md) | a cheap gate is red, reproducing a hosted red locally, plan mode, a CI or security-gate change (CI token permissions) |
| [`references/monitor-and-inbox.md`](references/monitor-and-inbox.md) | monitor exits, `--watch` rows, resume, settle rule, inbox rows and waves |
| [`references/review-threads.md`](references/review-threads.md) | thread states, review bodies, comment replay, `yeet reply` drafts |
| [`references/merge-loop.md`](references/merge-loop.md) | heavy admission label, job triage, branch-deletion contract, base-conflict rows, `yeet siblings` |
| [`references/gh-rest.md`](references/gh-rest.md) | any GitHub call: `yeet gh` instead of `gh pr` |
| [`references/sweep-retire.md`](references/sweep-retire.md) | `sweep --retire` refusals and holders |
| [`references/stacks.md`](references/stacks.md) | recover an existing two-layer stack, diagnose `stack-*` holds and adopt a rewritten layer |
| [`references/run-artifacts.md`](references/run-artifacts.md) | verdict, packets, proof ledger |
| [`references/failure-handling.md`](references/failure-handling.md) | any failed publish, proof, or hosted job, reading a red job's log mid-run |
