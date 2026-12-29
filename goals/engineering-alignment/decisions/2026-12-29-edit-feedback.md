---
title: "Apply proven safe fixes to the edited file and report remaining violations"
date: 2026-12-29
reversal: "Disable automatic writes while retaining diagnostics and all CI checks. Remove an individual fixer from the automatic set if its safety tests fail."
---

Apply formatting and tested syntax fixes only to the edited revision. Skip writes on concurrent changes. Leave behavior, side-effect imports and cross-file moves to the agent. Report remaining findings so safe automation does not hide failures.
