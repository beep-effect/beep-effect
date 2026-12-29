---
title: "One job named Gate judges the checks a merge needs"
date: 2026-12-26
reversal: "Delete the job gate from check.yml and skipDraftGate from CheckOutcome.ts. While Gate is not required, nothing depends on it."
---

Benjamin's answer to question 5 of the CLI round: `Gate` replaces 11 of the 13 required checks.
Secret Scanning and Security stay required under their own names. This change adds the job and
does not make it required. That is a later step, after at least ten pull requests on which `Gate`
is red exactly when one of its 11 checks is red or missing.

- `Gate` reads the shard jobs of Lint, Test Unit and Test Integration. Their joins are skipped
  when all is well, so they cannot show that the shards ran.
- A job may be skipped only when Change Profile or Test Plan gives the reason. A missing,
  cancelled or unreadable answer is red. An empty integration list on a code change is red.
- For the heavy lanes it reads the result of each lane. Lint Policy and Build are not required
  today, so it prints them and they do not decide.
- `Gate` is red on a draft and on a pull request from a fork, because no heavy lane runs there.
- Yeet reads `Gate` on a draft as skipped. Otherwise `yeet ready` could never make a draft ready
  once `Gate` is required. It counts each of the 11 checks as required on a draft, also when the
  ruleset names only `Gate`, so a red one still refuses.
- On a ready pull request a red or pending `Gate` holds Yeet like every other check. That is wanted
  while it runs beside the others: a `Gate` that is red alone is a fault to find before the switch.
