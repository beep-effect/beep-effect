---
title: A complete job log without flake text counts as an ordinary failure, even when its steps cannot be told apart
date: 2026-12-25
reversal: Delete `jobLogRulesOutFlake` and its use in `readFailedLog`; every log whose failed steps cannot be bounded then needs manual attention again.
governs:
  - src/commands/Ci/FlakeClass.ts#jobLogRulesOutFlake
  - src/commands/Ci/CiRerunRunnerLoss.ts#readFailedLog
enforcedBy:
  - test/ci-rerun-runner-loss.test.ts#a whole log that rules out a flake
  - test/ci-rerun-runner-loss.test.ts#withholds the answer for flake text in any step, whatever code failure stands beside it
---

`Rerun Runner Loss` stopped with an error on ordinary failures. GitHub gives step times in whole seconds, stamps only the first line of a message and marks no error when a container action fails, so the failed step often could not be cut out of the job log. A lost runner in the same run was then never re-run.

The step boundaries only decide whether a timeout or a TS2589 belongs to the failed step. When no part of the log holds either, giving any part to the failed step gives the same answer: no re-run. What the tests of a finished run printed does not count. The failures Vitest itself reports do. That needs a complete log, so it must end with the runner's clean-up.

On 143 saved logs of failed jobs, 59 could be read before. The other 84 now count as ordinary failures. A log that holds flake text still needs exact boundaries or a person.

Rejected: pairing step headers with the API's steps in order. It took twice the code, and a tool that prints a header of its own could turn a real failure into a re-run.
