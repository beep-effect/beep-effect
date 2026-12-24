---
title: An account reading stays current for seven minutes, one refresh cycle and a margin
date: 2026-12-24
reversal: Set AccountHeadroomSpec.freshnessBound in packages/tooling/library/palantiri/src/AccountHeadroom.ts back to five minutes, and the account-headroom entry in .claude/hooks/session-ledger.sh to 300.
governs:
  - src/commands/Accounts/Accounts.schemas.ts#staleReadingOf
  - src/commands/Accounts/AccountsUsage.service.ts#isFreshAt
enforcedBy: []
---

This changes the five-minute figure in `2026-12-23-stale-usage-ranks-unknown.md` and `2026-12-21-accounts-claude-field-freshness.md`; their rules stay.
T3 Code keeps the cycle below only while one of its windows is in use; `2026-12-24-accounts-ask-t3-to-refresh.md` covers the rest.
Reason: sampled on 2026-12-24, T3 Code rewrote each healthy usage file 5m00s to 5m22s after the last one, and the board reads the files once a minute. With a five-minute limit a healthy account turned `unknown`, or lost its borrowed limit resets and credits, for up to a minute and a half of every cycle. Claude accounts on the proxy did the same, because their poll floor is also five minutes. The longest gap seen (5m22s) and one board refresh (1m) come to 6m22s.
The Claude poll floor stays at five minutes: it limits how often Anthropic is asked, not how long an answer counts.
The startup hook holds each parcel's own limit in seconds, because it runs without the CLI. It used one figure for every line, which kept a host-pressure reading fresh for minutes when its parcel allows one. `session-route-resolver.test.ts` checks the hook against the specs.
Rejected: a separate limit for T3 readings, because the board, the Palantiri parcel, `accounts serve` and the startup hook would then disagree about the same account.
