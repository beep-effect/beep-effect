---
title: "Slice 5 fixes the coverage comparison name"
date: 2026-12-21
kind: checkpoint
lane: "fix/coverage-context-name"
reversal: "Revert this slice to restore the false admission output and the two conditional names together."
---

The reusable workflow retired its old coverage producer in #3116. Admission had set `legacy_coverage` to the string `false` ever since. The comparator and its gate report now both name `Heavy / Coverage Regression` directly. Removing the constant and resolving the two names produces the same parsed workflow as this change. A replay of the guard skips a docs PR, either individual docs signal and a cancelled run. It admits a source PR and a push to main. The check remains non-required and still gates Yeet. Historical runs retain their reader alias. Restoring the old expression makes the name and dead-output assertions fail. All 70 CI runner security tests passed on both Node and Bun with a single worker and a 90-second local timeout. The repository timeout, comparison code and coverage floors are unchanged.
