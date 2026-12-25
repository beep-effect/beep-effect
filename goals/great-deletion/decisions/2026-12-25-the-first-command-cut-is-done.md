---
title: "The first command cut is done and the core phase has started"
date: 2026-12-25
kind: checkpoint
reversal: "None needed, this records state"
---

P5 and P6 are complete. The last pull requests were #3916 (corpus restore tool),
#3925 (CI research commands), #3926 (one practice service) and #3930 (research,
files, image, corpus and QA commands). Two things of P5 stay open on the host: the
move of the running units to the new service, and docket intake, which stays off.

The repository went from 43,464 tracked files to about 12,570.

P7 has started. Its order of work:

1. Move the shared parts out of the command groups that go later. Moves only.
2. Delete what nothing reaches, then the checkers and ledgers that cost a change in
   every pull request.
3. Build the one required check, and beside it the small new commands for publishing
   and merging.
4. Switch the callers, then delete the old publishing core and the GitHub ledger.
5. Replace the laws and the knowledge checks, move CI under the one check, shrink
   the goal and session commands, move the machine tools out.

A check leaves a job only in the pull request where another job already runs it
before merge, and that pull request names both.
