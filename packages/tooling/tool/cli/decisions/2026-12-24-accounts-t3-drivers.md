---
title: The accounts board reads T3 Code's usage files for Codex, Cursor and Antigravity as well as Claude
date: 2026-12-24
reversal: Restrict T3Driver in src/commands/Accounts/AccountsUsage.service.ts to claudeAgent, and let dedupeAccountUsages keep the first readable row for the other providers.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#T3Driver
  - src/commands/Accounts/AccountsUsage.service.ts#t3Usage
  - src/commands/Accounts/AccountsUsage.service.ts#borrowPlan
  - src/commands/Accounts/AccountsUsage.service.ts#reportAfter
  - src/commands/Accounts/Accounts.schemas.ts#isSameAccountAmong
enforcedBy: []
---

T3 Code writes the same usage file for every provider it runs, and the board dropped all but Claude's. Cursor stayed at whatever a collector last captured, Antigravity had no quota at all, and a host without the proxy had no Codex panel.
Reading a file T3 Code already wrote polls nobody, so D17 (no Cursor usage scraper in this repo) still holds. The board may also ask T3 Code for a new reading: `2026-12-24-accounts-ask-t3-to-refresh.md`.
The newest readable observation now wins for every provider. Only Claude merges details between readings; the others borrow a missing plan, because T3 Code names Cursor's plan after the client ("Grok Build account") and only the collector knows it.
It also wins between polls: when a source fails and only an older file answers, the previous reading stays. An Antigravity login T3 Code has not read counts as a failed read, not as a sign-in without usage, so it never replaces an earlier reading.
A rejected proxy login for any provider but Claude shows as `needs login`, because nothing else would ask for the sign-in, unless another login of the account was not rejected or another source has a current reading, judged at the report's own time after the poll. A setup token in T3 Code still works without Claude's proxy login. A Claude instance on a custom API endpoint gets no row: it runs on the local proxy, whose accounts have theirs, and its organization id belongs to one of them, so an organization alone never matches accounts.
Two Codex logins can share an email and draw on different quotas, so `isSameAccountAmong` is the one rule for merging, keeping, reusing and marking. While at most one account id is known for an email, the ids of the last report included, the email decides. Once several are known, only equal ids match, and a row without an id keeps its own row and gets nobody else's quota.
T3 Code leaves the id out when it cannot read the usage. Such a row takes the id its own file named in the last report, or two failed reads would turn two accounts into one. `otherSources` remembers each file, which stands only for the account it named last. An id that was only inferred is stored as `likelyAccountId`, never as `accountId`, because one guess would put a reading on the wrong account once a second one appears.
Every report is merged and given its kept readings in one step (`retainLastGood`), so an account keeps one row even when no login of it can be read. The stored snapshot is made from the raw poll over the report stored last (`reportAfter`), because a board's finished rows hold older ids and erased accounts another process had added. A report that began to read (`readAt`) before the stored one changes nothing in the snapshot. One stamped later than now counts as older.
An account T3 Code knew stays for a week when its file and a newer collector reading go at once and no login was asked. While no id is known for an email, a failing T3 file takes over that email's last reading. A Claude reading reused inside the poll floor belongs to its login, not to the file it came from.
Antigravity meters Claude and GPT models in a second session window, which keeps the kind `session` with a scope. Only the unscoped session can mark an account as capped.
Rejected: merging the older poll underneath the stored rows, because a finished row no longer says whether its file named the account; a new window kind for scoped sessions, because the Palantiri parcel decodes kinds strictly; showing windows whose id is not in the table, because their meaning is unknown.
Accepted limit: a file that yields no row is remembered only while a kept row lists it, and what only the older of two overlapping polls saw is missing until another poll sees it.
