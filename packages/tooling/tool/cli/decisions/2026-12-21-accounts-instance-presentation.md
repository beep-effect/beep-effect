---
title: Apply machine-local T3 presentation overrides after pool defaults
date: 2026-12-21
reversal: Remove the presentation pass from mergeT3Settings and the matching status projection.
governs:
  - src/commands/Accounts/AccountsPool.logic.ts#presentationDiff
enforcedBy: []
---

Pool-managed Claude and Codex instances opt into usage. Explicit permissions win, including
denials. T3's PROVIDER_PRESENTATION lists the supported drivers. ACP instances receive names
only. Overrides never create standalone instances. The plan and status compare the same
presentation fields without returning credentials.
