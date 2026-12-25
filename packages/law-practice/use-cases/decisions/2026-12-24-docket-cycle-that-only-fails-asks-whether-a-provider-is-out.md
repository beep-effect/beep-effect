---
title: A docket cycle in which every message fails records nothing until a provider outage is ruled out
date: 2026-12-24
reversal: Delete failOnProviderOutage and its call in makeService's pollOnce, and record a failed message in the loop as soon as it fails.
governs:
  - src/DocketIntake/DocketIntake.service.ts#failOnProviderOutage
  - src/DocketIntake/DocketIntake.service.ts#makeService
enforcedBy: []
---

A failed message is held in memory until every message of the cycle has been tried. If one of them settled, the providers work and the held failures are recorded: one more attempt each, and a needs-review entry once the retry budget is spent.
If none settled, the cycle asks whose fault it is. Microsoft Graph is out when it throttled every message, or when two or more messages failed with the same other Graph label. Otherwise the model gets one very small question. When a provider is out the cycle fails with that label and writes no attempt, outcome, calendar entry or cursor. When the model answers, the failures are about the messages and are recorded.
Reason: with a dead model key every message fails. Counting those failures against the messages fills the calendar with needs-review entries that are about the key and not about the mail.
Rejected: deciding by the failure label alone, because a provider reports an empty credit balance as an ordinary invalid request and a single oversized message can be rate limited for ever; and never recording a cycle that only fails, because one unreadable message would then stop the loop and never reach the attorney.
