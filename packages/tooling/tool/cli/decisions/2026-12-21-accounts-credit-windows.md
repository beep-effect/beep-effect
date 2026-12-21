---
title: Compute grant balances within the active UTC window
date: 2026-12-21
reversal: Remove grant configuration and cost queries and retain only provider-reported balances.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#grantInterval
enforcedBy: []
---

A grant starts at grantedAt and expires exclusively at expiresAt. Monthly grants advance from the
original UTC calendar anchors. Omitting a recurring expiry ends each grant at the next start.
An expired grant has zero remaining even if no administrator key is available.

The [Anthropic guide](https://platform.claude.com/docs/en/build-with-claude/usage-cost-api)
specifies decimal cents. The [OpenAI costs endpoint](https://platform.openai.com/docs/api-reference/usage/costs)
returns amounts in currency units. Sum every page before subtracting spend. Neither contract
exposes the promotional balance. Venice reports bundled and cash balances directly. Gemini's
configured cap cannot establish unused funds.

Sum the active grants for each organization. Their intervals all contain the observation time, so one cost query from the earliest active start counts overlapping spend once. Show the first active expiry. In a gap, show the next grant or the most recent expiry.
