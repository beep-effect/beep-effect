---
title: The accounts board reads T3 Code's usage files for Codex, Cursor and Antigravity as well as Claude
date: 2026-12-24
reversal: Restrict T3Driver in src/commands/Accounts/AccountsUsage.service.ts to claudeAgent, and let dedupeAccountUsages keep the first readable row for the other providers.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#T3Driver
  - src/commands/Accounts/AccountsUsage.service.ts#t3Usage
  - src/commands/Accounts/AccountsUsage.service.ts#borrowPlan
  - src/commands/Accounts/Accounts.schemas.ts#isSameAccountAmong
enforcedBy: []
---

T3 Code writes the same usage file for every provider it runs, and the board dropped all but Claude's. Cursor stayed at whatever a collector last captured, Antigravity had no quota at all, and a host without the proxy had no Codex panel.
Reading a file T3 Code already wrote polls nobody, so D17 (no Cursor usage scraper in this repo) still holds.
The newest readable observation now wins for every provider. Only Claude merges details between readings; the others borrow a missing plan, because T3 Code names Cursor's plan after the client ("Grok Build account") and only the collector knows it.
The newest reading also wins between polls: when a source fails and only an older file answers, the previous reading stays.
A rejected proxy login for any provider but Claude shows as `needs login` unless another login of the account was not rejected, or another source has a reading the report counts as current (seven minutes old at most, with no window reset since), because nothing else would ask for the sign-in. The report judges that at its own time, read after the poll, so a reading that expires during a slow poll hides nothing. Claude keeps its older rule: a setup token in T3 Code works without the proxy login.
An Antigravity login T3 Code has not read counts as a failed read, not as a sign-in without usage, so it never replaces a reading T3 Code took earlier.
A Claude instance on a custom API endpoint gets no row: it runs on the local proxy, whose accounts already have theirs. Its organization id belongs to one of them, so accounts are never matched by organization alone.
Two Codex logins that share an email can still draw on different quotas. T3 Code writes the ChatGPT account id as the organization id, and the proxy login has the same id, so rows with the same email but different ids stay apart. `isSameAccountAmong` is the one rule for this. Merging rows, keeping a last good reading, reusing a recent poll and marking the signed-in account all use it. While at most one id is known for an email, the email decides. Once several are known, only equal ids match, so a row without an id keeps its own row and gets nobody else's quota, and a CLI login without an id marks no account. The ids in the last report count as known too: when one account's file disappears, a collector snapshot without an id must not pass for the other account.
T3 Code leaves the id out when it cannot read the usage, so a row without one first takes the id its own file named in the last report; otherwise two failed reads in a row would turn two accounts into one. A row lists the other files that named its account (`otherSources`), so a file whose reading lost to a newer one is remembered too. Among the accounts that share an email a file stands for one only, the last one it named. When a file names another account, it leaves the old account's list, and an account whose own T3 file did that goes at once, even if the new account's row shows the proxy's reading.
Every report is merged and then given its kept readings in one step (`retainLastGood`), for the board and for the stored snapshot alike. The stored one can be newer than the live screen's last report, and merging against another report than the kept readings come from stored one account twice. An account keeps one row even when none of its logins can be read, so merging rows that were merged before changes nothing.
A Claude reading reused inside the five-minute poll floor belongs to the login it stands in for, not to the file it was read from, so it does not claim a T3 file that has moved on.
An id that was only inferred is never stored as `accountId`. A row without an id that stands for the only known account notes it as `likelyAccountId`. That still counts as evidence that the account exists, so a second account is noticed when it appears, but it never makes two rows equal. Stored as a plain id, one guess would put a collector's figures back on the named account after a second one appeared.
Antigravity meters Claude and GPT models in a second session window. It keeps the kind `session` with a scope, and only the unscoped session can mark an account as capped.
Rejected: a new window kind for scoped sessions, because the Palantiri parcel decodes the kinds strictly; showing windows whose id is not in the table, because their meaning is unknown.
