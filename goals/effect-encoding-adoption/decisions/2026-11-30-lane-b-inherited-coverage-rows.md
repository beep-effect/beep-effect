---
title: "Lane B carries the #3691 coverage rows as inherited"
date: 2026-11-30
lane: "feat/encoding-lane-b-archives-xml"
pullRequest: 3701
reversal: "Delete this file once #3706 is on main and the lane's Coverage Regression run is green."
redAttribution:
  finalPullRequest: 3701
  reds:
    - { context: "Heavy / Coverage Regression", attribution: inherited, fixPullRequest: 3706 }
---

The Coverage Regression rows on #3701 for @beep/identity, @beep/schema src/ProtobufInt64Input.ts and @beep/utils src/Array.ts come from #3691 on main, not from this lane; #3706 fixes them on main and this lane merges main rather than copying the fix. Rows for files this lane changed are fixed here with tests.
