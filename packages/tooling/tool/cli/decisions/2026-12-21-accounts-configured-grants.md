---
title: Distinguish configured API grants from unavailable administrator access
date: 2026-12-21
reversal: Collapse configured-grant into admin access unavailable and remove the separate board description.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#makeBillingReader
  - src/commands/Accounts/Accounts.view.ts#billingDescription
enforcedBy: []
---

Individual Console accounts can have grants without access to organization cost reports.
An active grant without an administrator reference is configured-grant. A missing staged
administrator key or a rejected request indicates admin access unavailable. Show the configured
amount and expiry in either case. Only a measured balance can establish remaining funds
while a grant is active. Gemini keeps its separately configured monthly cap.

Only configured-grant uses the grant label. A monthly allowance without an expiry, such
as Venice, retains its configured amount and explicitly reports an unavailable balance
when its first read fails. Dated entries retain their amount and access status.
