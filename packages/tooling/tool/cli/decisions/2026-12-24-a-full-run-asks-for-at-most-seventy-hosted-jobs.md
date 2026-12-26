---
title: A full pull-request run asks for at most 70 GitHub-hosted jobs
date: 2026-12-24
reversal: Raise or drop the ceiling here and in docs/runbooks/ci-hosted-settings.md; no code reads it.
governs:
  - src/commands/Ci/CiLanePartitions.ts#CI_LANE_PARTITIONS
enforcedBy: []
---

Benjamin ruled on 2026-12-24 that one full pull-request run asks for at most 70 GitHub-hosted jobs. All repositories of the organization share 60 such jobs at a time, so a split makes the longest job shorter but the queue longer.

A simulation gave the minutes until all hosted jobs are done. For one full run alone, 101 jobs took 16.2 minutes, against 19.9 with the 65 to 69 jobs of that day. For fifteen runs at once they took 97.6 minutes, against 91.7. With the citation tests gone and 70 jobs, it was 13.1 and 64.4 minutes.

On 2026-12-26 full runs asked for 44 to 46 jobs. A pull request that also starts Vercel Deploy and Hub pipe security can reach 50. Each red split lane adds its aggregate job, at most five more, so 55 is the most. Two follow-up workflows can add up to 13: the check for missed fleet events, up to eight jobs, starts together with the run, and the check for lost runners adds one job for each of the five workflows that fails. Jobs on our own fleet do not count. Nothing enforces the ceiling, so count the jobs before a split.

Rejected: a ceiling of 60, and splitting at once to about 100 jobs. Benjamin also ruled out new spending on 2026-12-24, so the heavy pool of our fleet stays at five machines.
