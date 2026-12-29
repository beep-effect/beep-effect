---
title: The ruleset requires Gate, Secret Scanning and Security
date: 2026-12-26
reversal: Make the ruleset require the checks behind Gate by name again, in code and on GitHub at the same time.
governs:
  - src/commands/Ci/CiGovernance.ts#ciGovernanceCommands
enforcedBy: []
---

Benjamin ruled that one check, `Gate`, stands for the quality checks a merge to `main` needs. Secret Scanning and Security stay required under their own names. `ci ruleset --check` and the deploy guard in `@beep/infra-github` compare the code with the live settings.

- `Gate` reads the shard jobs of Lint, Test Unit and Test Integration. Their joins are skipped when all is well, so they cannot show that the shards ran.
- A job may be skipped only when Change Profile or Test Plan gives the reason. A missing, cancelled or unreadable answer is red. So is an empty integration list on a code change.
- `Gate` is red on a draft and on a pull request from a fork, because no heavy lane runs there. GitHub counts a skipped check as passed, so the single names let such a pull request through.
- Nobody merges over a failed required check.
