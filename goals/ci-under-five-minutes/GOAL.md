# GOAL: every CI job under five minutes

Repo root: the current working directory. All paths are repo-relative.

Outcome: every CI job in every workflow finishes in under five minutes of runner
time, sized for a 3:30 median, with every check still in place.

This is a compact `/goal` launcher. The contract is in:

- `goals/ci-under-five-minutes/README.md`
- `goals/ci-under-five-minutes/SPEC.md`
- `goals/ci-under-five-minutes/PLAN.md`
- `goals/ci-under-five-minutes/decisions/`
- `goals/ci-under-five-minutes/ops/manifest.json`

Read those first, then `AGENTS.md`. The operator's rulings in `decisions/`
outrank older CI goals.

Scope:

- In: workflows, setup actions, the repo CLI's Ci and Quality commands, slow
  tests, and the shard plans of jobs that outlive great-deletion.
- Out: the citation shards, anything great-deletion removes, more machines or
  paid runners, and queue wait.

Workflow:

1. Take the next open step in `PLAN.md`. Check for an open pull request that
   already covers it.
2. Make the job cheaper first. Split it only if it is still slow, and keep a full
   pull-request run at 70 hosted jobs or fewer.
3. Prove the new time on a hosted run and record it in the pull request.
4. Keep pull requests small, at most three open, each merged through the normal
   gate.
5. Record changed calls as files under `decisions/` and update the step's status.
6. Steps before 11 do not wait for great-deletion. Step 11 waits for its phase 5.

Come back to Benjamin only for spend, a check that would get weaker, or a finding
that contradicts a ruling.

Acceptance: every box in `SPEC.md` is ticked with measured times, a reflection
exists, and
`bun run beep goals completion refresh --slug ci-under-five-minutes` prints
verified.

Verification:

```sh
test "$(wc -m < goals/ci-under-five-minutes/GOAL.md)" -le 4000
jq . goals/ci-under-five-minutes/ops/manifest.json
git diff --check -- goals/ci-under-five-minutes
```
