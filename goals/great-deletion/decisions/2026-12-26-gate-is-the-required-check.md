---
title: "The ruleset requires Gate, Secret Scanning and Security"
date: 2026-12-26
reversal: "Put the saved JSON of ruleset 10240248 back, then revert this change. This works while the 11 jobs behind Gate keep their names."
---

Benjamin's answer to question 5 of the CLI round, second part. `Gate` takes the place of 11 names
in the ruleset of `main`. Secret Scanning and Security stay under their own names.

- The live ruleset changes first, then this change merges at once. `ci ruleset --check` and the
  deploy guard in `@beep/infra-github` compare the code with the live settings.
- `required` in the lane list still means that a merge needs the lane. `ci ruleset --check` reads
  the lanes behind `Gate` as `Gate`.
- A relaxed merge judges each check behind `Gate` by name. If it judged only `Gate`, one red check
  on `main` would excuse every fault of a pull request. `Gate` is judged beside them. A reason
  given for one check does not cover `Gate`, which can be red for a second cause, such as a
  skipped heavy lane. When `Gate` is red on `main` too, a missing lane does not hold a relaxed
  merge. That is the rule for unfinished checks since S11, and this change keeps it.
- Hosted Lint Policy still leaves the JSDoc and home path checks to JSDoc Ratchet and Repo Sanity,
  because `Gate` needs both jobs.
- GitHub counts a skipped check as passed. The 11 names did not hold a pull request whose heavy
  lanes were all skipped. `Gate` does (tested on #3991).
- The merge App keeps its right to pass over the rules for now. It ends in a separate live edit
  after Yeet is deleted.

Order of the switch, and of its reversal:

1. Ask the orchestrator to stop relaxed merges. An older checkout knows only the live names and
   would accept a new fault while `Gate` is red on `main`.
2. Wait until no run of `deploy-infra-github.yml` is open, so that no deploy writes over the edit.
3. Save the ruleset, change the three names, read it back and compare everything else.
4. Merge this change, wait for its deploy, and read the ruleset again.
5. Relaxed merges start again only from a checkout that contains this change.
