---
title: the check lane takes its Turbo width from a self-hosted runner's cores and memory
date: 2026-12-24
reversal: Return GITHUB_HOSTED_CHECK_CONCURRENCY from githubActionsCheckConcurrency for every Actions runner, and delete selfHostedCheckConcurrency.
governs:
  - src/commands/Ci/CiLane.ts#selfHostedCheckConcurrency
  - src/commands/Ci/CiLane.ts#githubActionsCheckConcurrency
enforcedBy:
  - test/ci-lane.test.ts#keeps the PR-shape check two tasks wide on a GitHub-hosted or unnamed Actions runner
  - test/ci-lane.test.ts#sizes the PR-shape check from the host on a self-hosted Actions runner
  - test/ci-lane.test.ts#gives a self-hosted check one task per two cores, within its memory and between two and eight
---

Every GitHub Actions run of the check lane was two tasks wide, because GitHub-hosted runners with 16 GB lost contact at higher widths. Heavy / Check runs on the self-hosted fleet, with 8 or 16 cores and 62 GiB. There, two tasks kept the host about 46% busy and used 8.3 GiB at the peak, measured over the whole lane on 2026-12-24.

So the self-hosted width is one task for every two cores: 4 on the 8-core hosts and 8 on the 16-core ones. Memory is the second limit, 4 GiB for each task after 8 GiB for the host, which is more than the measured use. The ceiling is 8. `RUNNER_ENVIRONMENT`, which GitHub sets on every runner, tells the two kinds apart; anything other than `self-hosted` keeps 2. `BEEP_QUALITY_CHECK_CONCURRENCY` still wins over both.

The check census still runs after the Turbo run. It reads the declarations that run builds, and its counts mean something only on a tree that type-checks. Its rows also stay one at a time, because the check time it reports would otherwise depend on what else the host was doing.

Rejected: one width for every Actions runner. At 4 it brings back the lost hosted runners, and at 2 it leaves half of the fleet host idle.
Rejected: a width set in heavy.yml, which a pull request takes from `main`, so the width could not be proved on the pull request that changes it.
