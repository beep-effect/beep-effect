---
title: "The ruleset requires Gate, Secret Scanning and Security"
date: 2026-12-26
reversal: "Put the saved JSON of ruleset 10240248 back, then revert this change. This works while the 11 jobs behind Gate keep their names."
---

Benjamin's answer to question 5 of the CLI round, second part. `Gate` takes the place of 11 names
in the ruleset of `main`. Secret Scanning and Security stay under their own names.

- The live ruleset changes first, then this change merges at once. `ci ruleset --check` and the
  deploy guard in `@beep/github-infra` compare the code with the live settings.
- `required` in the lane list still means that a merge needs the lane. `ci ruleset --check` reads
  the lanes behind `Gate` as `Gate`.
- A relaxed merge judges each check behind `Gate` by name. If it judged only `Gate`, one red check
  on `main` would excuse every fault of a pull request. `Gate` itself is judged when no check
  behind it is red, for example when a heavy lane was skipped.
- Hosted Lint Policy still leaves the JSDoc and home path checks to JSDoc Ratchet and Repo Sanity,
  because `Gate` needs both jobs.
- GitHub counts a skipped check as passed. The 11 names did not hold a pull request whose heavy
  lanes were all skipped. `Gate` does (tested on #3991).
