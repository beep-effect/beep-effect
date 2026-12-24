---
title: Preserve recent Claude details within a weekly cycle
date: 2026-12-21
reversal: Return the newest complete row from dedupeAccountUsages without supplementing it.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#mergeClaudeDetails
  - src/commands/Accounts/AccountsUsage.service.ts#expireClaudeDetails
  - src/commands/Accounts/Accounts.schemas.ts#windowResetSince
enforcedBy: []
---

The statusline can refresh after every prompt and omits scoped windows, plan, reset grants and prepaid credits. So the newest readable observation of each account wins and keeps its source and observation time for the row age, and its gaps are filled in descending observation order, matching windows by kind and scope. A zero balance or count is a reported value, not a gap.
Only borrow fields observed within the freshness limit before the poll (five minutes at first, now the one in `2026-12-24-accounts-freshness-covers-a-refresh-cycle.md`). A source with a weekly reset must match the newest reading's weekly reset. Judge by the observation time, because a failed poll can advance the attempt time without updating any quota. Keep the latest attempt across all rows for rate limiting.
Each borrowed window, plan, credit list, reset count and reset detail carries its own borrowed time. A later merge keeps that time, and each field expires by it on reuse, on failed-poll fallback and when a staged v3 report is read. Native fields have none and follow the primary reading. Older reports still decode.
A reset is judged against when its own window was read: a borrowed window by its borrowed time, any other by the row's reading. It never moves an observation time or the account's poll time, so it cannot extend the life of a borrowed window or trigger another poll early. What a reading with a reset window then shows is decided in `2026-12-23-stale-usage-ranks-unknown.md`.
