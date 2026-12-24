---
title: The accounts board reads T3 Code's usage files for Codex, Cursor and Antigravity as well as Claude
date: 2026-12-24
reversal: Restrict T3Driver in src/commands/Accounts/AccountsUsage.service.ts to claudeAgent, and let dedupeAccountUsages keep the first readable row for the other providers.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#T3Driver
  - src/commands/Accounts/AccountsUsage.service.ts#t3Usage
  - src/commands/Accounts/AccountsUsage.service.ts#borrowPlan
enforcedBy: []
---

T3 Code writes the same usage file for every provider it runs, and the board dropped all but Claude's. Cursor stayed at whatever a collector last captured, Antigravity had no quota at all, and a host without the proxy had no Codex panel.
Reading a file T3 Code already wrote polls nobody, so D17 (no Cursor usage scraper in this repo) still holds.
The newest readable observation now wins for every provider. Only Claude merges details between readings; the others borrow a missing plan, because T3 Code names Cursor's plan after the client ("Grok Build account") and only the collector knows it.
The newest reading also wins between polls: when a source fails and only an older file answers, the previous reading stays.
A rejected proxy login for any provider but Claude shows as `needs login` unless T3 Code has a reading the report counts as current (seven minutes old at most, with no window reset since), because nothing else would ask for the sign-in. Claude keeps its older rule: a setup token in T3 Code works without the proxy login.
An Antigravity login T3 Code has not read counts as a failed read, not as a sign-in without usage, so it never replaces a reading T3 Code took earlier.
A Claude instance on a custom API endpoint gets no row: it runs on the local proxy, whose accounts already have theirs. Its organization id belongs to one of them, so accounts are never matched by organization alone.
Two Codex logins that share an email can still draw on different quotas. T3 Code writes the ChatGPT account id as the organization id, and the proxy login has the same id, so rows with the same email but different ids stay apart. A row without an id joins the only id its email has, or keeps its own row when there are several.
Antigravity meters Claude and GPT models in a second session window. It keeps the kind `session` with a scope, and only the unscoped session can mark an account as capped.
Rejected: a new window kind for scoped sessions, because the Palantiri parcel decodes the kinds strictly; showing windows whose id is not in the table, because their meaning is unknown.
