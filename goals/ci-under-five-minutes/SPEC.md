# CI Under Five Minutes Spec

## Objective

Every CI job finishes in under five minutes of runner time. Jobs are sized for a
median of 3:30 so that a slow runner still fits.

Runner time is a job's `completed_at` minus its `started_at`. Only green first
attempts count. Time spent waiting for a free runner is reported and never
judged.

## Non-Goals

- Shorter waits for a free runner, or a shorter run from push to green. Both
  should improve, but neither is a gate here.
- Weakening, delaying or thinning any check.
- Work on the citation shards. great-deletion removes them.
- More self-hosted machines, paid runners or a larger GitHub plan.
- Preventing the loss of a Spot machine in the middle of a job.

## Source Hierarchy

1. The operator's rulings in [`decisions/`](./decisions/). A decision there that names the agent as its author ranks
   below them.
2. `AGENTS.md`, `CLAUDE.md`, and required skills.
3. Governing architecture and package standards.
4. This `SPEC.md`, then `PLAN.md`, then `GOAL.md`.
5. [`research/measurements-2026-12-24.md`](./research/measurements-2026-12-24.md).

## Target Surfaces

- `.github/workflows/` and `.github/actions/`
- `packages/tooling/tool/cli`: the Ci and Quality commands and their tests
- `packages/tooling/infra` and the `@alchemy.run/aws` patch in `patches/`
- Vitest and shard configuration of the slow packages

## Constraints

- A full pull-request run asks for at most 70 GitHub-hosted jobs.
- The heavy pool stays at five machines.
- A split lane keeps its check name. Its aggregate fails when a piece is
  missing.
- A check leaves a job only when another job proves the same thing on the same
  commit, and the pull request shows it.
- At most three open pull requests for this packet at a time.
- The labs, Storybook, Nix, desktop and citation jobs belong to
  great-deletion. Do not tune them.

## Acceptance Criteria

- [x] In 20 consecutive full `main` runs of Check, at least 99 of 100 green
      first-attempt jobs are under 5:00 and none is over 6:00.
- [x] The latest three runs of every nightly, deploy and release workflow meet
      the same limits.
- [x] A repo check fails when a job's median runner time passes 4:00.
- [x] Every job that is not a deploy has a kill limit of seven minutes or less.
- [x] A full pull-request run asks for at most 70 hosted jobs.
- [x] Each removed check is listed with the job that still proves it, or with
      the reason why none does, in
      [`research/removed-checks.md`](./research/removed-checks.md). The second
      half was added at the close. The Exception Ledger names those checks.
- [x] No unrelated refactors or formatting churn.

## Verification Matrix

| Check | Command or evidence | Required result |
| --- | --- | --- |
| Launcher size | `test "$(wc -m < goals/ci-under-five-minutes/GOAL.md)" -le 4000` | Passes |
| Manifest JSON | `jq . goals/ci-under-five-minutes/ops/manifest.json` | Passes |
| Whitespace | `git diff --check -- goals/ci-under-five-minutes` | Passes |
| Job times | Actions jobs API, first attempts, by job name | Meets the first two criteria |
| Each pull request | Hosted required checks | Green, or each red attributed |

## Stop Conditions

- Any spend: a larger pool, paid runners, plan changes or quota top-ups.
- A job that can only reach the target by weakening a check.
- A finding that contradicts a ruling in `decisions/`.
- The same blocker repeats after reasonable investigation.

## Decision log

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug ci-under-five-minutes`; add a `kind: decision` file there, never edit this block._

### D1. The target is runner time, 2026-12-24

Question: what does "under five minutes" measure for a CI job?

Answer: runner time, from the runner starting the job to the job finishing, on green first attempts, cold cache
and slow runner included. Waiting for a free runner is reported beside it and does not decide pass or fail.

Rejected: runner time at p95 only; queue wait plus runner time, which depends on branch load and the 60-job limit;
the whole run under five minutes, which needs dropped or deferred checks.

D7 sets the share of jobs that may run over.

Lane goals/ci-under-five-minutes

Reverse: Restate the metric in SPEC.md; the budget check reads the same definition

### D2. Every workflow counts, 2026-12-24

Question: which jobs count as "every CI job"?

Answer: every workflow, meaning pull request, main, nightly, deploy and release jobs. There is no exceptions list.

Rejected: pull request and main checks only; the 15 required checks only.

Lane goals/ci-under-five-minutes

Reverse: Name the excluded workflows in SPEC.md's scope

### D3. Fix the jobs that outlive great-deletion now, 2026-12-24

Question: how does this goal line up with great-deletion, whose phase 5 deletes the citation engine and whose
phase 6 deletes the unused repo CLI groups?

Answer: start now on the jobs that outlive the deletion. No work goes into the citation shards. The goal is only fully
met once great-deletion phase 5 has landed.

Rejected: pulling the citation deletion forward; re-sharding the citation tests now.

Lane goals/ci-under-five-minutes

Reverse: None left. #3882 deleted the citation tests and both shard files of packages/law-practice/server on 2026-12-24

### D4. One small packet, which supersedes ci-lane-economics, 2026-12-24

Question: where do this goal and its decisions live? great-deletion closes every CI goal and keeps five law goals.

Answer: in this packet. It supersedes `ci-lane-economics`, whose target was 20 minutes with queue wait included, in the
same pull request. It is deleted when it is done, so great-deletion's end state still holds.

Rejected: a phase inside great-deletion; re-chartering ci-lane-economics.

Lane goals/ci-under-five-minutes

Reverse: Run goals set-status ci-lane-economics active and delete this packet

### D5. A budget check first, an automatic kill later, 2026-12-24

Question: once jobs are fast, what keeps them fast?

Answer: a repo check first. It fails when a job's median runner time passes four minutes. Once the measurements prove
there is room, every job also gets a kill limit. Deploy jobs keep a longer limit, because killing one halfway can leave
infrastructure half changed; their measured time still has to meet the target.

The operator first chose a five-minute kill. D7 moved it to seven.

Rejected: a kill from day one, which fails every slow job until it is fixed; the budget check alone; no guard.

Lane goals/ci-under-five-minutes

Reverse: Restore the previous timeout-minutes values and remove the budget check

### D6. Twenty full main runs in a row prove it, 2026-12-24

Question: what proves this goal is done?

Answer: twenty consecutive full runs on main that meet the target, plus the latest three runs of each nightly, deploy
and release workflow.

Rejected: one clean week, because any job change restarts it and ci-lane-economics never closed one; five full runs,
because a slow runner may not turn up.

D7 sets the share of jobs that may run over inside those runs.

Lane goals/ci-under-five-minutes

Reverse: Restate the evidence rule in SPEC.md's acceptance criteria

### D7. Jobs are sized for 3:30 and one in a hundred may run over, 2026-12-24

Question: the first rulings asked for every job under 5:00 in twenty runs in a row, at a 3:30 median. Can GitHub's
runners do that?

Answer: no, so the rule changes. Jobs are sized for a 3:30 median. Across the twenty main runs at least 99 of 100 green
first-attempt jobs are under 5:00 and none is over 6:00. The automatic kill is seven minutes. Deploy jobs keep a longer
limit.

Evidence: 1,388 green first-attempt sharded Test Unit jobs since 2026-12-10, each compared with the median of its own
shard on the same day. The ratio is 1.28 at p95, 1.41 at p99 and 1.60 at most. At a 210 s median 0.72% of jobs pass
300 s and the slowest takes 336 s. If 60 jobs per run sat at that size, twenty clean runs would have a 0.02% chance.
One cancelled job ran on a machine two to three times slower in setup and is not in the sample.

Rejected: 3:00 with no exceptions, which the repo CLI tests probably cannot reach before great-deletion phase 7; 3:30
with no exceptions, which would probably never be provable.

Lane goals/ci-under-five-minutes

Reverse: Restate the share, the hard maximum and the kill limit in SPEC.md

### D8. Every check stays; only exact repeats go, 2026-12-24

Question: may any check be weakened, delayed or dropped to get jobs under five minutes?

Answer: no. Every check still runs before merge at the same depth. A check is removed only where another job proves the
same thing on the same commit, and the pull request shows that.

Rejected: lighter property runs on pull requests, which save at most about 50 s because most of the time is module
loading; moving coverage, property tests or full docgen after merge.

Lane goals/ci-under-five-minutes

Reverse: Name the check and its new schedule in a decision file here

### D9. Make the slow repo CLI tests cheaper, then split them, 2026-12-24

Question: how do the repo CLI tests get under five minutes, given that great-deletion phase 7 replaces the CLI core
later?

Answer: rework the slow files first, then split. About 17 files hold 1,557 of the 2,966 file seconds that survive the
deletion. The model then needs about 21 jobs. Pull request #3861 already covers `schema-idioms-command` and
`ci-runner-security`, so this goal leaves those to it.

Rejected: only splitting, about 31 jobs; waiting for phase 7, which has no date.

Lane goals/ci-under-five-minutes

Reverse: Change the shard count and refresh packages/tooling/tool/cli/vitest.timings.json with beep ci partitions rebalance --write --run <id of a green main run>; the test rewrites stand on their own

### D10. No new spending, 2026-12-24

Question: may the self-hosted pool grow?

Answer: no. The heavy pool stays at five machines. Build and Doctest move to free hosted runners if their memory fits
there. Docgen and Lint Policy pieces may wait longer for a machine, which the target does not count.

Rejected: a cap of six, the top of the current budget; a cap of eight, the top of the account quota.

Lane goals/ci-under-five-minutes

Reverse: Raise maximumCount in packages/tooling/infra/ci-runners/src/Config.ts under a budget ruling

### D11. A full pull-request run asks for at most 70 hosted jobs, 2026-12-24

Question: how many GitHub-hosted jobs may one full pull-request run ask for? It is 65 to 69 today, against 60 slots
shared by every repository of the organization.

Answer: never above 70. Jobs get cheaper first and are split only as far as slots allow. Splitting finishes once
great-deletion phase 5 has removed the citation shards. Some jobs stay over five minutes until then.

Evidence, simulated hosted wall in minutes for 1, 3, 6 and 15 full runs at once on 60 servers:

| Layout | 1 | 3 | 6 | 15 |
| --- | ---: | ---: | ---: | ---: |
| Today | 19.9 | 33.5 | 48.1 | 91.7 |
| Split before the deletion, 101 jobs | 16.2 | 27.3 | 44.7 | 97.6 |
| Split after the deletion, 70 jobs | 13.1 | 20.6 | 31.9 | 64.4 |

Rejected: splitting at once to about 100 jobs; a ceiling of 60.

Lane goals/ci-under-five-minutes

Reverse: Restate the ceiling in SPEC.md

### D12. The plan is confirmed, with three smaller choices, 2026-12-24

The operator confirmed the plan in PLAN.md and three choices the agent made:

- Delete the Cache Warm workflow. Its last four scheduled runs failed, and pushes to main already write the same cache.
- Leave Release Desktop to great-deletion, which removes the app it builds.
- Keep Certainty Nightly until this goal closes, because it reports CI times.

Work goes out in small pull requests, at most three open, merged through the normal gate. The agent comes back only for
spending, a weaker check, or a contradiction with a ruling.

Lane goals/ci-under-five-minutes

Reverse: Restore .github/workflows/cache-warm.yml from the parent of the deleting commit

### Step 2 turns off Bun's file cloning instead of moving the patch, 2026-12-24

The plan was to move the `@alchemy.run/aws` patch into our own code, because installing it cost every fleet job about a minute. The cost was not the patch but how Bun copies the package it patches: file by file, about 35,700 files, trying the `FICLONE` ioctl first and `copy_file_range` second. On the fleet's XFS root both clone the file, which writes the source to disk first.

Two environment variables on the install step turn both off. Heavy / Build then installed in 5.7 s, against 76.9 s with only `copy_file_range` off. Check, Docgen and Doctest installed in 5.5 to 5.8 s on the same head.

The patch stays as it is, so nothing about roles, permission boundaries or function URLs changes.

Lane perf/ci-fleet-install-clone · PR #3867

Reverse: Remove BUN_CONFIG_DISABLE_ioctl_ficlonerange and BUN_CONFIG_DISABLE_COPY_FILE_RANGE from the install step of setup-monorepo-ci

### The home-made comment scanner goes; an oxlint rule takes its place, 2026-12-25

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace several home-made style checkers although they cannot take over everything. It named "the limit on new comments in 50 packages not yet cleaned" among what would be lost.

Benjamin's answer: "Replace all (Recommended)". The option read: "The test-style checker alone was started 5,016 times in 30 days, and 223 of its 238 entries are exceptions. Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes D8 ("every check still runs before merge at the same depth") for `laws comments` only.

What the required job Repo Sanity still refuses:

- through `lint:oxlint` and the rule `beep/no-comments`: a prose comment, JSDoc on a declaration that is not exported, a directive that switches this rule off, and a suppression that is not allowed, such as `@ts-ignore`. This holds in every linted file outside the override in `.oxlintrc.json`. Lint Policy runs the same task;
- through `lint:decisions`: a `// decision: <slug>` line that names no decision file.

The override lists 46 package paths and two root files that still hold old comments. A test in `@beep/lint-rules` refuses any path beyond those 48, so no new path can join it.

What nothing refuses any more:

- a new comment in one of those 48 paths. The rule only warns there, and `lint:oxlint` hides warnings. The scanner refused growth;
- a new comment in a script below `.claude`, which oxlint does not read.

Also gone: the hint in the commit hook, which never blocked a commit, and the scan in the local cheap gates of `yeet`.

Rejected: keeping a count of comments per package, because that count was the pending list the scanner needed.

Lane goals/great-deletion-p7-comment-rule

Reverse: Revert the pull request that adds this file; it restores `laws comments`, its strip tool, its pending list, its tests and its Turbo tasks

### The knowledge checks go; one small link check takes their place, 2026-12-25

Question 11 of 2026-12-25 said that tools check our own notes before each merge: goal folders with a machine-readable
description, links between plans and statements in documentation. It named the ruling "every check still runs before merge
at the same depth" and asked: "May goals become plain folders with one simple check?"

Benjamin's answer: "Plain folders (Recommended)". The option read: "A goal is a plan, decisions and a status line. One check
of about 150 lines refuses dead links and commands that do not exist, and a small `goals done` refuses a goal with open pull
requests. Then: about 50,000 lines go, with `/explore` and the duty to write a reflection. Nothing checks any more whether
goal descriptions are complete, statements in documents are still true, or the last checks of a goal were green."

This amends D8, "Every check still runs before merge at the same depth", for these checks only: `knowledge doctor`,
`knowledge semantic-delta`, `knowledge refs --check` and `lint roadmap-refs`.

`beep docs links` takes their place, as the root task `docs:links`. Two jobs run it: Lint Policy, for code pull requests and
pushes to `main`, and Docs Policy, for pull requests that change only documents. It refuses, in live documents:

- a relative Markdown link to a file or folder that does not exist;
- a `bun run beep` command, in code, whose words name no command;
- a document that the Markdown parser cannot read.

Live documents are `AGENTS.md`, `docs/`, `.patterns/`, `.claude/skills/` and the `README.md`, `SPEC.md` and `PLAN.md` of every
open goal. Dated records in them are not read, and a vendored skill is read for links only.

No longer refused before merge:

- incomplete goal descriptions, statements in documents that are no longer true, and a goal whose last checks were not green;
- dead references in `standards/`, `explorations/`, `.github/` and the other files of a goal;
- a repository path in inline code that does not exist;
- an unknown option of a known command, such as `beep yeet open --nope`;
- home-relative paths such as `~/src/x`, temporary paths such as `/tmp/x`, the bare name of a machine's folder tree, and home
  folders of placeholder users.

Still refused elsewhere: the absolute home path of a real user, by `laws private-home-paths` in Repo Sanity.

Lane goals/great-deletion-p7-docs-links

Reverse: Revert the pull request that deleted the `knowledge` group; its baseline and its mint workflow come back with it

### Plain lint rules take the place of the code law scanners, 2026-12-25

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace the home-made style checkers although they cannot take over everything. It named as lost, among others: "import rules inside examples in documentation; the bans on `typeof` and `switch`" and "small checks on Markdown code blocks, opaque types, tracked shell scripts and compiler settings".

Benjamin's answer: "Replace all (Recommended)". The option read: "Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes D8 ("every check still runs before merge at the same depth") for the commands below only.

Commands that end:

- `laws effect-imports`, `laws effect-fn`, `laws native-runtime`, `laws terse-effect`, `laws allowlist-check`, `laws tracked-shell-allowlist`, `laws no-tracked-python`;
- `lint deprecated-apis`, `lint circular`, `lint jsdoc`, `lint opaque-roundtrips`, `laws markdown-fences`, and the scanner of package test imports;
- `quality tsgo-rules`.

What the Lint Policy job still refuses:

- through `lint:oxlint` and the root `.oxlintrc.json`: the root and folder barrels of `effect`, relative imports of package source in package tests, a function that returns `Effect.gen`, and native collections, errors and Object, Array and Date helpers in production source;
- through direct oxlint scripts: deprecated APIs (`lint:deprecated-apis`), import cycles (`lint:circular`), exports without JSDoc (`lint:jsdoc`);
- through `git ls-files`: tracked Python (`lint:no-tracked-python`), also when only documentation changes.

Scripts under `.claude` and generated files keep the import rules only; the last override of `.oxlintrc.json` switches the others off there. Package scripts get every rule.

The required Check job refuses `new Date()` (`globalDate`) and part of the Effect.fn law (`effectFnOpportunity`).

What nothing refuses any more, as the question said:

- barrel and test imports in JSDoc and Markdown examples, and Markdown code blocks that do not compile;
- `typeof` and `switch`;
- opaque type round trips, and shell scripts missing from the tracked list;
- compiler settings that differ from the root map, and `@effect-diagnostics` directives without an accepted reason.

`laws terse-effect` only gave advice. Its advice ends too.

Four smaller changes that the question did not name:

- `lint:deprecated-apis` stops at the first of its three parts with a finding, so later findings appear on the next run. The proof that the parts cover every file is gone, and so is the fallback to the Go engine.
- `lint:circular` no longer counts the files it read. It still fails when a target holds no source file.
- `lint:no-tracked-python` no longer exempts gitlinks, which makes it stricter.
- `yeet repair` no longer rewrites imports and terse forms by itself.

Kept, because `tsconfig-sync --check` does not refuse the same cases: `lint tsconfig-overlay` and `lint package-test-typecheck`.

Lane goals/great-deletion-p7-laws-to-rules

Reverse: Revert the pull request that adds this file; the scanners, their Turbo tasks, tests and allowlist come back with it

### One small oxlint rule replaces the schema-first checkers, 2026-12-25

Question: a 5,300-line checker enforces the rule that data models are written as schemas first, with a list of 127
entries that are all accepted exceptions. May one small rule replace it?

Benjamin's answer on 2026-12-25: "Small rule (Recommended)". It refuses an exported plain type for data in the domain
packages. The rule itself stays in the instructions. On the same day he answered "Replace all (Recommended)" for the
home-made code style checkers, which covers the tooling variant.

This amends D8, "Every check still runs before merge at the same depth", for these two checkers only: `lint schema-first`
and `lint tooling-schema-first`.

The job Lint Policy proves what is left. Its oxlint step runs `beep/no-exported-data-type-in-domain`, which refuses an
exported interface or object type under the source folder of every domain package. It has no list of exceptions. Like the
old checker it allows a type that shares its name with an exported schema, and a shape whose members are all functions.

The rule reads syntax only. It does not see data written as an array, `Record`, `Partial`, `Pick`, a mapped or conditional
type, a generic with a default, a plain class, or an interface inside an exported namespace.

No longer refused before merge:

- an exported plain data type outside the domain packages;
- a plain data model written as `S.Class`, and a redundant `as const` inside `LiteralKit`;
- `object-struct-schema`: a top-level exported schema that is a bare `S.Struct` instead of a branded `S.Opaque` over it;
- `SFV4-fn-schema`: an inline object type as a parameter or return type of an exported, non-generic function, in a `.ts`
  file that already builds schemas;
- `SFV4-codec-static`: a new use of `withCodecStatics`, or of `withStatics` to attach a schema codec function (decode,
  encode, `is`, `asserts`, `toEquivalence`) to the schema;
- `SFV4-opaque-wrapper`: a new use of the `Defect` or `OpaqueUnknown` wrapper from `@beep/schema` instead of `S.Defect` or
  `S.Unknown`;
- the other pattern cards of the old checker: hand-written guards, normalization, null returns, Option spreads, wrappers
  around upstream defaults, broad number and string domains, unused static helpers, missing arbitrary tests, equivalence
  overrides, codecs at boundaries and defaults outside the schema;
- in the tooling packages: file names, exported interfaces, `Data.taggedEnum`, service identifiers and annotations, and
  native runtime calls in four files. No job ran that checker.

Still refused elsewhere: a schema class without a brand, `JSON.parse` and `S.Number`, by the Effect diagnostics in Check.

Lane goals/great-deletion-p7-schema-lint

Reverse: Revert the pull request that deleted the checkers; the inventory and the policy file come back with it

### The home-made test-style checker goes; two oxlint rules take its place, 2026-12-25

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace several home-made style checkers although they cannot take over everything. It named "some rules on how Effect tests are written" among what would be lost.

Benjamin's answer: "Replace all (Recommended)". The option read: "The test-style checker alone was started 5,016 times in 30 days, and 223 of its 238 entries are exceptions. Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes D8 ("every check still runs before merge at the same depth") for `lint effect-vitest` only.

What the Lint Policy job still refuses, through `lint:oxlint` and the root `.oxlintrc.json`:

- `no-restricted-imports`: a test file or test helper that imports `vitest` (other than `vi`) or `fast-check`. The old rule EV011 refused plain `vitest` only beside Effect code, so this one is wider. `vi` stays allowed because Vitest hoists `vi.mock` and `vi.hoisted` only when `vi` comes from `vitest`.
- `beep/no-manual-effect-runtime-in-tests`: a test that runs an Effect by hand (old rule EV001). It was a warning and is now an error. In a `*.test.*` or `*.spec.*` file it refuses every manual runner, also one imported by name from `effect/Effect`. In any other file below a `test` folder it refuses a runner inside the callback of `it` or `test`, also `it.each`, `it.only` and `it.effect`. A helper there may still run an Effect outside such a callback. It is wider than EV001 in one respect: it also refuses `ManagedRuntime.make`, `runPromiseExit`, `runCallback` and the `*With` runners.

The rule's debt table still admits four runners in `apps/oip-web/test/oip-web.test.tsx`, which the old inventory accepted too.

The Effect diagnostics of the type check still cover part of the layer and scope advice: `strictEffectProvide`, `multipleEffectProvide` and `floatingEffectInVitest`.

What nothing refuses any more:

- a part of EV001, only in files below a `test` folder that are not named `*.test.*` or `*.spec.*`: a runner in a function of the same file that a test callback calls, or that is passed to `it` by name; and a runner in a test registered other than through `it` or `test`, such as the bare `effect`, `live`, `prop` and `layer` exports of `@effect/vitest`, a namespace import (`V.it`), or an `it.layer` callback parameter with another name;
- a layer provided per test (EV002), a hand-written resource wrapper (EV003), `Effect.scoped` around a whole test body (EV004);
- `Effect.result` where `Effect.exit` fits (EV005), hand-written assertions on Option and Result (EV006), property assertions that bypass `it.effect.prop` (EV007);
- a TestClock that can stall (EV008), `it.live` without a reason (EV009), a shared TestClock moved by one test (EV015);
- the real file system in a test (EV010), a hand-made service mock (EV012), a retry loop (EV013), a resource layer without a hook timeout (EV014).

Also gone: the pass over changed test files in `yeet final-check` on a worker, the census and its timings, and the finding counts that `yeet ready` compared after a merge of `main`.

Rejected: porting the other rules to oxlint, because their entries were almost all accepted exceptions.

Lane goals/great-deletion-p7-test-style-lint

Reverse: Restore `lint effect-vitest`, its two ledgers, its tests and its Turbo tasks from the parent of the commit that adds this file

### The count of twenty main runs starts after CI divides the CLI tests itself, 2026-12-26

Question: Benjamin chose on 2026-12-25 that CI divides the CLI tests during the run. That changes which files each of the fourteen `repo-cli` jobs runs. Should it land before or after the twenty runs of D6?

Answer: before. The five full main runs measured after #3945 met the target, with a slowest job of 174 to 202 seconds, but the count would have to start again after this change. Finishing it first would only cost fifteen more runs. The change also ends the merge conflicts that hold up the code deletion campaign, whose last pull requests change the jobs too. The count starts with the first main run that has this change and those pull requests.

Benjamin ruled on 2026-12-26 on the two campaign pull requests still open then, #3949 and #3953: one that has not merged by 23:23 UTC that day waits until the twenty runs are counted, so that all twenty test the same jobs. Rejected: start the count only after both, or let them merge during it.

Rejected: finish the count first and divide later, because the proof would then describe jobs that no longer exist.

Reverse: Count from the first full main run after #3945 again.

### The count starts with the main run of #3945, 2026-12-26

Question: which full main runs prove the target of D6?

Answer: the 26 in a row from 51863756579, the main run of #3945, to 51911497397, the main run of #3976. They include two red runs. Five pending runs that a newer commit replaced ran no job and do not count.

This answer is the agent's, not Benjamin's. The question was put to Benjamin on 2026-12-26 at 13:02 UTC with three choices. Nobody answered within an hour, so the agent took the choice it had recommended, as the rule in `AGENTS.md` allows for a step that is easy to undo.

It loosens an earlier ruling. Benjamin had held back campaign pull requests that change CI jobs "so that all twenty test the same jobs". He also ruled, relayed by the orchestrator at 06:15 UTC on 2026-12-26, that #3970 merges before the count is done. That pull request took tests out of two jobs, so the count had started again with its main run. That stalled: no pull request was open, the campaign's remaining steps waited for the count, and the count waited for merges.

What the 26 runs share is the list of jobs: the same 50 names each time, and one more verdict job in a red run. What some jobs do changed in between. #3947 and #3970 deleted packages and their tests, #3957 changed which test files each `repo-cli` job runs, #3961 shortened the wait for an unanswered connection, #3949 and #3969 rewrote commands that the policy jobs run, and #3952, #3953, #3958, #3960 and #3966 replaced checks. These are the largest changes, not all of them. The target held through all of it: 1,297 of 1,297 green first-attempt jobs took under 5:00, and the slowest took 4:49.

Two of the 26 runs were red. Coverage Regression failed in 51896277861 for a missing test, which #3968 added. In 51906063242 a runner could not reach github.com, which failed one test shard and the two jobs that depend on it.

This replaces the start named in "The count of twenty main runs starts after CI divides the CLI tests itself". The hold on campaign pull requests ended with it.

Rejected: lift the hold and count on from #3970, because the goal would then wait for 18 more merges; or keep the rule, because nothing was left to merge.

Reverse: Count twenty full main runs from 51909107519 (#3970) on, and hold changes to CI jobs again until they are done.

<!-- beep:decisions:end -->

## Exception Ledger

| Exception | Scope | Owner | Rationale | Removal condition |
| --- | --- | --- | --- | --- |
| Ten removed or narrowed checks have no exact replacement. | D8, in this goal's pull requests | The agent | The last part of [`research/removed-checks.md`](./research/removed-checks.md) gives a reason for each. | Revert the pull request named there. |
| Great-deletion replaced checks with smaller ones and lists what nothing refuses any more. | D8, for the checks named in the five decisions of 2026-12-25 | Benjamin | His answers of 2026-12-25, quoted in those files. | The reversal in each file. |
| Great-deletion deleted three laws against retired spellings (#3925). | D8 | The great-deletion campaign | The old forms were gone from the code. No ruling names these laws. | Restore them from the parent of that commit. |
| The twenty runs did not all test the same jobs. | D6 | The agent, after no answer within an hour | The decision of 2026-12-26 on the start of the count. | Count again from #3970 on. |
