---
title: The live accounts screen reacts to keys, sizes and answers as they come, on its own background
date: 2026-12-24
reversal: Return src/commands/Accounts/Accounts.tui.ts to a one-second loop that starts a due poll and redraws, and drop SCREEN_BACKGROUND from Accounts.view.ts.
governs:
  - src/commands/Accounts/Accounts.tui.ts#watchAccounts
  - src/commands/Accounts/Accounts.view.ts#accountsScreenInk
  - src/commands/Accounts/Accounts.view.ts#waitingForText
enforcedBy: []
---

The screen checked once a second whether to do something, and showed nothing of a poll until its slowest account had answered. One slow provider made the whole board look stuck.
A poll now starts the moment `r` is pressed. A press during a poll starts one more after it, however often the key was pressed. A new window size redraws at once. Each account updates when it answers, and the title line names the providers still waited for.
These early reports are only for the screen. The stored snapshot is still written once, from the finished poll, so nothing else ranks on half a report.
The screen paints a solid dark background and gives the terminal's own back on exit, because the operator's terminal is transparent and whatever was behind it showed through the text. Text has a contrast of at least 4.5:1 on it and frames 3:1. `accounts status` paints no background, since its output lands among other text or in a file.
A frame equal to the last one is not written again, and each frame is sent as one synchronized update, so nothing flickers over SSH.
