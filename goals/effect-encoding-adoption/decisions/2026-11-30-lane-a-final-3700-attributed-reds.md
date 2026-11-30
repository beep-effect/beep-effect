---
title: "Lane A final #3700 attributes its Coverage Regression red to #3691"
date: 2026-11-30
lane: "feat/encoding-lane-a-owned-formats"
pullRequest: 3700
reversal: "Delete this file once #3706 lands and Coverage Regression is green on #3700's head."
redAttribution:
  finalPullRequest: 3700
  reds:
    - { context: "Heavy / Coverage Regression", attribution: inherited, fixPullRequest: 3706 }
---

Run 46340125364 on head cada66d957b reds Heavy / Coverage Regression on five rows, all in files #3691 (kit-no-throw) changed on main: `@beep/identity` totals branches 98.99 < 99, `schema/src/internal/ProtobufInt64Input.ts` functions 80 < 87.5, and `utils/src/Array.ts` functions 82.6 < 88.46, lines 92.68 < 96.36 and statements 90 < 93.65. #3700 changes no file in `@beep/identity`, `@beep/schema` or `@beep/utils` (`git diff --name-only origin/main...HEAD` lists none), and its own rows (`GitHubContent.ts`, mcp-kit `client.ts`) pass on this run. The fix is #3706 (fix/kit-no-throw-coverage-floors); this lane does not copy it.
