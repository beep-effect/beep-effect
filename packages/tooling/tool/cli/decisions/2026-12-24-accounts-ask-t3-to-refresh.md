---
title: The accounts board asks T3 Code to read its accounts again when a reading is over five minutes old
date: 2026-12-24
reversal: Drop refreshT3 from makeAccountsUsageLive in src/commands/Accounts/AccountsUsage.service.ts. The board then shows T3 Code's files as it finds them.
governs:
  - src/commands/Accounts/AccountsUsage.service.ts#isT3Due
  - src/commands/Accounts/AccountsUsage.service.ts#askT3
  - src/commands/Accounts/AccountsUsage.service.ts#pollDue
enforcedBy: []
---

This corrects a premise in `2026-12-24-accounts-freshness-covers-a-refresh-cycle.md` and in the runbook: T3 Code does not rewrite its usage files every five minutes while it runs. It does so only while one of its windows is in use. On a workstation left alone it skipped two rounds, and at 11 minutes every Claude account there was `unknown`. The board was right that the readings were old; nothing had asked for newer ones.
The board, `accounts status` and a live Palantiri headroom read now run `t3 usage limits --refresh` when a reading T3 Code took is over five minutes old, or could not be read. T3 Code reads its accounts with its own credentials, so no credential leaves it. One ask reads every account, even a Claude one T3 Code read a minute ago; T3 Code itself skips only an Antigravity account it read under five minutes ago. Claude Code, which T3 Code runs to read a Claude account, can answer from a reading it still holds, and T3 Code dates that answer as new. The board asks again after five minutes, or at once when another reading has come due since it last asked. The last ask is kept in the report, so a one-shot run just after a board's poll does not ask again.
This changes `2026-12-24-accounts-t3-drivers.md`, which said that reading a T3 file polls nobody. T3 Code may now read Cursor's usage because the board asked it to. D17 still holds: this repo has no Cursor scraper.
Claude logins on the proxy wait for T3 Code's answer, because it may have just read the same account. Every other login is polled at the same time.
T3 Code answers before its files are written, so the board reads them again for up to a second.
The flag needs a T3 Code build that has it. An older build or a server that is not running changes no reading. When a server does not answer within 35 seconds, that poll keeps the readings it had; T3 Code goes on, and the next poll shows what it wrote. One that answers can still leave a reading as it was. The board says why, how long ago it asked and for which accounts, naming three at most. The report keeps the files that are still over five minutes old or unreadable since the ask, and the board names its old rows that use one, because T3 Code can write a slow account's file well after it has answered. A file without an account id may match no row, and then the board says nothing rather than name another account with the same email. The command's own output is never shown, because it can hold more than the reason.
A board that reads another directory through `BEEP_T3_USAGE_DIR` never asks, because no server is known to own those files.
Rejected: a T3 Code that always refreshes, because every host would then poll all day with nobody looking; T3 Code's performance profile, because it works only while a client is connected and speeds up other background work too; showing the age and nothing more, because Claude rows would still go old whenever T3 Code is idle; not asking for a reading over a week old, because on a host left alone that long every reading is that old and none would be renewed.
