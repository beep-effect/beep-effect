---
title: Preserve recent Claude details within a weekly cycle
date: 2026-12-21
reversal: Return the newest complete row from dedupeAccountUsages without supplementing it.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#mergeClaudeDetails
  - src/commands/Accounts/AccountsUsage.service.ts#expireClaudeDetails
  - src/commands/Accounts/Accounts.schemas.ts#restarted
enforcedBy: []
---

The statusline can refresh after every prompt and omits scoped windows, plan, reset grants and
prepaid credits. Prefer the newest readable observation for each account. Keep its source and
observation time for the row age. Fill gaps in descending observation order, matching windows
by kind and scope. A zero balance or count is a reported value.

Only borrow fields observed less than five minutes before the poll. If the contributing source
has a weekly reset, it must match the newest reading's weekly reset. Use the observation time
for this check because a failed poll can advance the separate attempt time without updating
any quota. Keep the latest attempt across all rows for rate limiting.

Each borrowed window carries its own borrowedAt instant. The outcome also records each
borrowed plan, credit list, reset count and reset detail timestamp independently. A later
merge preserves those original timestamps. Expire each field at five minutes on reuse,
on failed-poll fallback and when reading a staged v3 report. Native fields have no borrowed
timestamp and remain governed by the primary reading. Older reports still decode.

A reset changes only the displayed usage and reset time. Keep the window's original
observation and the account's poll time so an estimated reset cannot extend the life of
a borrowed window or trigger another poll early.
