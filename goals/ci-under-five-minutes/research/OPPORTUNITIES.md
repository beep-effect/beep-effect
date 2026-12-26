# Friction receipts: ci-under-five-minutes

1. **A probe dispatched from a branch waits forever, silently.** Doing: running a diagnostic
   version of `fleet-lane-probe.yml` from a throwaway branch to time the fleet install.
   Evidence: run 51645156078 stayed `queued` from 18:36Z to 19:09Z on 2026-12-24 while newer
   Heavy jobs were picked up. `docs/runbooks/aws-cost-operations.md` says the runner group
   admits the workflow from `main` only; the workflow file does not. Prevention: a first job
   on a hosted runner in `fleet-lane-probe.yml` that fails when the ref is not `main` and
   names the rule. #3963 makes such a probe skip at once when it asks for a fleet runner.
2. **One of Bun's two file-clone switches looked like both.** Doing: shortening the fleet
   install (#3867). Evidence: with `BUN_CONFIG_DISABLE_COPY_FILE_RANGE=1`, Heavy / Build still
   installed in 76.9 s (job 159628172225). Bun's copy routine tries the `FICLONE` ioctl first,
   and `BUN_CONFIG_DISABLE_ioctl_ficlonerange` is its separate switch. A local system-call
   trace could not show this, because ext4 has no clone. Prevention: read the copy routine
   before choosing a switch, and prove a fleet-only cost on the fleet. With both off, the same
   job installed in 5.7 s.
3. **Tests depended on a folder that an unrelated native build left behind.** Doing: dropping
   the `ssh2` and `cpu-features` builds (#3868). Evidence: 21 cases of
   `research-library-evidence.test.ts` failed with `ENOENT ... mkdtemp '~/.cache/...'`; the
   likely creator was node-gyp. Prevention: a test that needs a folder creates it.
4. **`apt-get install ./file.deb` downloads the package again.** Doing: installing two verified
   poppler packages (#3868). Evidence: the job log shows both fetched from the archive after
   the checksum passed, then a scan for services to restart; 14 s on a slow disk. Prevention:
   unpack verified files with `dpkg-deb --extract`.
5. **`beep ci failures` needs a token that `gh` will not print on a worker.** Doing: reading red
   jobs. Evidence: `gh did not return a gh login token (exit 1)`, while `gh api` works in the
   same shell. Prevention: let the command fall back to `gh api`.
6. **`yeet final-check` still runs a full affected lint on a worker.** Doing: writing the ready
   receipt for #3867, a two-file change. Evidence: every other heavy gate was deferred
   (`compute-profile=worker`), but `ci lane lint --affected` ran over nine minutes until it was
   stopped, because a change to a setup action marks most packages affected. Prevention: defer
   `lint` on the worker profile as well; the hosted Lint jobs run the same command.
7. **A fresh worktree looked impossible to type-check, so hosted CI found the compile errors.**
   Doing: pushing a review fix on #3877. Evidence: Heavy / Build, Heavy / Check and Test
   Integration (int-rest) all failed on one `error TS2322` in `LintLaws.command.ts`, and three
   unpublished lanes held 13 more errors. `tsrs -p` on the package needs every upstream `dist`.
   A throwaway root config that extends `tsconfig.json`, names only the changed files, clears
   `include` and `references` and sets `noEmit` reads workspace packages from source, and
   checked each lane in 7 to 17 s on one thread. Prevention: a `yeet final-check` step that does
   this for the changed files, cheap enough to run where local compute is reserved.
8. **An inventory keyed by line number turns red when a test moves.** Doing: adding lines above an
   accepted schema codec in a test file (#3878). Evidence: `lint schema-first` reported the
   unchanged declaration as new, and the fix was a commit that only changed a line number.
   Prevention: key those rows by file and declaration name.
9. **A lane split can turn its own timing report red.** Doing: splitting Docgen in three.
   Evidence: `CI_EFFECTIVE_LANE_SPECS` in `LaneTimings.ts` lists the sharded lanes by hand. A
   lane missing there has its skipped aggregator counted as a failure on every green run. All
   tests passed, and only a review found it. Prevention: a test that reads the shard jobs from the
   workflows and requires each such lane in that list.
10. **Two green PRs turned `main` red together.** Doing: merging #3877 and #3857 the same day.
    Evidence: one renamed the Repo Sanity options, the other added a test that used the old
    name. Each passed alone, and #3883 had to repair `main` before any lane could go green.
    Prevention: re-run the cheap type check of the changed files against current `main` at the
    merge gate.
11. **A bad merge subject is only caught after it is pushed.** Doing: merging `main` into two open
    lanes with a `merge: ...` subject. Evidence: Commitlint failed on #3873 and #3878, and as
    pushed history may not be rewritten, both PRs had to be replaced by #3885 and #3884.
    Prevention: run commitlint over the unpublished commits before `yeet` publishes a branch.
12. **A documentation example that runs also needs a package script.** Doing: marking pure examples
    as runnable so that new branches count as covered (#3897). Evidence: the examples passed, but
    Lint Policy failed because the package had no doctest script. Prevention: name the missing
    script in the same local check that accepts the runnable fence. The JSDoc guide now names the
    command that adds the script.
13. **"All required checks passed" is not "all checks passed".** Doing: calling a pull request final
    from its required checks. Evidence: Lint Policy and Coverage Regression are not required, and
    both turned red on `main` with #3895. Prevention: have the merge gate and the watcher name the
    checks that are still running, required or not.
14. **Moving a package between test jobs breaks pins far from the table.** Doing: repacking the unit
    bins (#3898). Evidence: the classifier's pinned rows name each bin, so 31 rows and a digest
    changed, and only hosted Repo Sanity runs that test. Every deletion lane that touches the bins
    conflicts there too. Prevention: a command that repacks the bins and renews the rows together.
15. **The shard plan counts test time only.** Doing: sizing the repo CLI shards (#3898). Evidence:
    loading and transforming files is about half of a shard's wall time and is not in the plan.
    Prevention: record the whole Vitest duration per shard and plan with it.
16. **Deleting a test file can drop the only test of code that stays.** Doing: removing the grouped
    test jobs on main (#3945). Evidence: `ci-push-legs.test.ts` went with the grouping code, and it
    also held the only pins on the Test Unit job's coverage path, the partition in its artifact
    name, and its timings command. Every check stayed green, and only an audit of removed checks
    found it. Prevention: the pull request that
    deletes a test file lists each assertion whose subject survives, and where it is tested now.
    `AGENTS.md` now asks for that list.
