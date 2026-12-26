# Checks this goal removed or narrowed

Read on 2026-12-25 over the 18 pull requests of this packet that had merged by
then, #3867 to #3945, and on 2026-12-26 over #3951, #3957, #3961, #3963 and #3977. One
group of readers listed every check that left a job, a second group tried to
refute each entry, and the doubtful ones were run or read again by hand. #3951,
#3961 and #3963 removed no check. Work that great-deletion removed has its own
decision files and is not listed here, but a row says so when a later deletion
changed what it describes.

Ten entries have no exact replacement. They come last, each with its reason.

## Removed as an exact repeat

| Pull request | What left | Where it still runs on the same commit |
| --- | --- | --- |
| #3877 | `laws private-home-paths --check` in Heavy / Lint Policy | Repo Sanity, step `lint:private-home-paths`, on every diff. It is a required check. |
| #3880 | The same command, and `lint coverage-owners`, over the real checkout inside a repo CLI test | Repo Sanity, steps `lint:private-home-paths` and `lint:coverage-owners`. The tests now use small fixtures. |
| #3885 | Second and later evaluations of one path in the classifier test: 636,193 mentions of 63,501 paths | The same step. All 4,385 pinned cases are still compared. |
| #3887 | Repeated source inventories in the coverage comparator, once per shard slice | Coverage Regression takes one inventory per package and compares every slice with it. |
| #3888 | The uncached `test` pass of Cache Warm | Test Unit and Test Integration, which never read a cached test result. |
| #3895 | 11 test files without a property, and the plain tests of six more, in the Property Laws sweep | Test Unit runs every test of those files, except `property-sweep-live-checkout.test.ts`. Repo Sanity runs that one, in step `ci:repo-sanity:repo-scans`. |
| #3898 | Integration runs of packages that have no integration test | Nothing ran there. |

## Moved or split

| Pull request | Before | Now |
| --- | --- | --- |
| #3877 | One process per package for the package laws | One or two processes over the same packages, in the same job. |
| #3888 | Both fleet runner reads in one job | Two jobs around a five-minute wait. |
| #3890 | One Docgen job | Three, each with a third of the packages. Heavy / Docgen is red unless all three pass. In a full run each shard checks all packages for unique output paths. A scoped pull request run did not have that check before either. |
| #3895 | Four Property Laws slices on a pull request, one nightly job | Five slices, and 19 nightly slices with one verdict job. No package fell out and the run counts are the same or higher. |
| #3898 | Each repo CLI shard failed when a source file was missing from its coverage report | Coverage Regression fails after it merges the shards. GitHub does not require that check, but the merge gate does. |
| #3945 | Main ran the 17 repo CLI shards in three jobs, with a check that no shard was lost | One shard per job, as on pull requests, and 14 shards. Test Unit and Heavy / Test Integration still refuse a missing or repeated shard. |
| #3957 | A committed list named the test files of each repo CLI shard | Each shard job divides the files Vitest collects, by saved timings. Coverage Regression still fails unless the shards together ran every file once. It runs on every diff that is not documentation only. `ci-divide-test-files.test.ts` and `ci-timed-sequencer.test.ts` test the division. |

## Replaced by an equal check

| Pull request | Before | Now |
| --- | --- | --- |
| #3868 | Poppler from the Ubuntu archive | A pinned poppler package. The same job still verifies `pdftotext`, and the archive is the fallback. |
| #3880 | One child process, repository walk, TypeScript program or scaffold per case in seven groups of repo CLI tests | One shared run per distinct input, with the same assertions. Great-deletion has since removed some of these tests with their commands (#3915, #3925, #3953). |
| #3887 | At least three Vitest starts per package in the coverage recount | A few warm processes. Each Test Unit shard still lists its files with `vitest list`, so the two methods check each other. |
| #3895 | 1,000 nightly cases from one seed for `@beep/annotation`, `@beep/markdown` and `@beep/rdf` | Four seeds with 250 cases each. Only `@beep/markdown` is left: #3947 deleted `@beep/rdf` and the property tests of `@beep/annotation`. |
| #3898 | One Oxlint process per rule fixture | One lint process per test suite, one for the automatic fixes and one for the legacy baseline. |
| #3945 | An exact kill limit pinned for seven lanes, the test shards and the nightly report | One rule over every workflow: seven minutes, or 40 for a deploy. A killed job never turns a check green. |

Two tests had lost a case, and the pull request that adds this file puts both
back:

- A red step in the hosted Lint Policy plan that starts everything at once
  still lets every other step run, the later stage included (#3877).
- The Test Unit job keeps its coverage path, the partition in its artifact
  name, and its timings command (#3945).

## Without an exact replacement

| Pull request | What is gone | Why that is acceptable |
| --- | --- | --- |
| #3888 | The uncached build, check and lint of Cache Warm, twice a month | D12 deletes the workflow. None of its eight scheduled runs since 1 September passed, and its two green manual runs in October only probed R2. A change to a global Turbo input gives every build and check task a new key, so main runs them without the cache. Lint tasks get one too, unless only a root `tsconfig` file changed. 38 commits in 30 days changed such an input; main's run was cancelled on at least four of them. On `a0eeb8a8c28` all 95 check and 95 lint tasks ran, and on `21afe46e1cc` all 111 of each. None of the 95 build keys on the first commit matched the second. |
| #3888 | The manual probe of the R2 cache | It tested a pilot that no workflow has used since 2026-11-18. |
| #3868 | Compiling the native code of `ssh2` and `cpu-features` during install | It was never a check, and both packages have since left the repository. |
| #3884 | Compiling documentation examples with the Go `tsc` | `tsrs` compiles the same files with the same options. It is the compiler the package checks use. |
| #3895 | A fresh worker for each repo CLI property file | The files listed as isolated still get one. A test reads the sources and fails when a file matches a known way to leak state and is not on that list. Test Unit already shared workers under the same list. |
| #3895 | Seven pinned seeds in `@beep/markdown`, in CI | They were labels, not seeds of past failures. The same properties run as often on the lane's seed, and nightly on changing seeds. #3947 deleted one of the seven with its test file. A local run still uses the other six. |
| #3898 | A fresh worker for each `@beep/markdown` test file under coverage | It cost 80 s. Every spy in those files is restored in a `finally` block, and other packages already share workers under coverage. |
| #3898 | A second shard reporting the same unloaded source file as uncovered | One shard still reports each file, and the merge fails when none does. |
| #3957 | Three refusals of the committed list: another number of shards than the job table, a shard weight that differs from the table, and a file in two shards | The list is gone, so it can no longer disagree with the table. Nothing refuses old, thin or empty timings. Every file still runs then, but the shards get uneven. The kill limit and the CI Job Budget show that. The tests of the division use made-up names, so only Coverage Regression checks it on the real files. |
| #3977 | The nightly score of the time from push to all required checks green, of green `main` runs and of runner minutes (Certainty Nightly) | D12 kept it only until this goal closes. It read finished runs and held no merge back. CI Job Budget reads the runner time of every job once a day, and `beep ci certainty` still gives the score by hand. |

A manual fleet probe can no longer finish a whole Test Unit or coverage lane on
one machine, because of the seven-minute limit (#3945). A pull request that
changes code runs its affected Test Unit shards, which also collect the
coverage that Coverage Regression compares.

In the hosted jobs of Check, Heavy Admit and the shard overflow that check out
the repository, a network connection that gets no answer now ends after about 20
seconds instead of 134 (#3961), so the checkout's own retries start sooner. The
other workflows keep the 134 seconds. That is a time limit, not a check.

The alarm for a lost runner now takes a failed job for an ordinary failure when
its complete log, leaving out the output of finished test runs, holds no text a
flake rule could match (#3942). The alarm never picks that job for a new run.

## Checks the code deletion campaign replaced or ended in the same days

Benjamin answered great-deletion's questions on 2026-12-25 with "Small rule (Recommended)", "Replace all
(Recommended)" and "Plain folders (Recommended)". Each answer amends D8 for the named checks only. The decision
files say what takes their place and list what nothing refuses any more. They move to
`goals/great-deletion/decisions/` when this packet is deleted.

| Pull request | What left | Decision file |
| --- | --- | --- |
| #3952 | `lint effect-vitest` | `2026-12-25-test-style-checker-goes.md` |
| #3953 | `lint schema-first`, `lint tooling-schema-first` | `2026-12-25-one-small-schema-rule.md` |
| #3958 | `laws comments` | `2026-12-25-comment-scanner-goes.md` |
| #3960 | `knowledge doctor`, `knowledge semantic-delta`, `knowledge refs --check`, `lint roadmap-refs` | `2026-12-25-knowledge-checks-go.md` |
| #3966 | The code law scanners, among them `laws effect-imports`, `laws native-runtime`, `lint opaque-roundtrips`, `laws markdown-fences` and `quality tsgo-rules` | `2026-12-25-law-scanners-become-lint-rules.md` |

One more pull request ended checks before those answers. #3925 deleted three laws that Lint Policy and Docs Policy ran:
`lint:retired-effect-paths`, `lint:retired-iri-authorities` and `lint:schema-tag-idioms`. They refused the old import
paths of Effect, the old addresses in identifiers, and `S.Literal` for a required tag field. The old forms were gone
from the code, and nothing refuses a new one. The pull request says so, but no decision file names these laws or amends
D8 for them.

Two scheduled workflows went as well. `skills-update-train.yml` (#3949) went because skills are now edited in the
repository, and with it the weekly comparison of the vendored skills with their authors' repositories.
`knowledge-baseline-mint.yml` (#3960) went because its baseline is gone.
