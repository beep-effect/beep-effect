# Checks this goal removed or narrowed

Read on 2026-12-25 over the 17 merged pull requests of this packet, #3867 to
#3945. One group of readers listed every check that left a job, a second group
tried to refute each entry, and the doubtful ones were run or read again by
hand. Work that great-deletion removed has its own decision files and is not
listed here.

Eight entries have no exact replacement. They come last, each with its reason.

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
| #3945 | Main ran the 17 repo CLI shards in three jobs, with a check that no shard was lost | One shard per job, as on pull requests. Test Unit and Heavy / Test Integration still refuse a missing or repeated shard. |

## Replaced by an equal check

| Pull request | Before | Now |
| --- | --- | --- |
| #3868 | Poppler from the Ubuntu archive | A pinned poppler package. The same job still verifies `pdftotext`, and the archive is the fallback. |
| #3880 | One child process, repository walk, TypeScript program or scaffold per case in seven groups of repo CLI tests | One shared run per distinct input, with the same assertions. |
| #3887 | At least three Vitest starts per package in the coverage recount | A few warm processes. Each Test Unit shard still lists its files with `vitest list`, so the two methods check each other. |
| #3895 | 1,000 nightly cases from one seed for `@beep/annotation`, `@beep/markdown` and `@beep/rdf` | Four seeds with 250 cases each. |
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
| #3895 | Seven pinned seeds in `@beep/markdown`, in CI | They were labels, not seeds of past failures. The same properties run as often on the lane's seed, and nightly on changing seeds. A local run still uses the seven. |
| #3898 | A fresh worker for each `@beep/markdown` test file under coverage | It cost 80 s. Every spy in those files is restored in a `finally` block, and other packages already share workers under coverage. |
| #3898 | A second shard reporting the same unloaded source file as uncovered | One shard still reports each file, and the merge fails when none does. |

A manual fleet probe can no longer finish a whole Test Unit or coverage lane on
one machine, because of the seven-minute limit (#3945). A pull request that
changes code runs its affected Test Unit shards, which also collect the
coverage that Coverage Regression compares.

The alarm for a lost runner now takes a failed job for an ordinary failure when
its complete log, leaving out the output of finished test runs, holds no text a
flake rule could match (#3942). The alarm never picks that job for a new run.
