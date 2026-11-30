---
title: "Commitlint red on b914202e3033 (#3687 squash subject)"
date: 2026-11-29
reversal: "Revert the checkMonitorSquashCommitlint hold in packages/tooling/tool/cli/src/commands/Yeet/internal/MonitorLoop.ts added by PR #3698."
---

The required Commitlint job in main Check run 46322348827 rejected the sentence-case squash subject of #3687. The readiness monitor omitted squash commitlint from its verdict. PR #3698 adds the missing hold.

The historical commit stays red and main history is preserved without a force push. The next main Check range starts at the push’s before-SHA, so the red does not carry to later commits.
