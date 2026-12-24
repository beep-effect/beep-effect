---
title: The accounts board is one table, with a second line only for something to act on
date: 2026-12-24
reversal: Restore the board body of src/commands/Accounts/Accounts.view.ts from before this date (rank number, status word, bar, and a wrapped detail line per account).
governs:
  - src/commands/Accounts/Accounts.view.ts#renderAccountsBoard
  - src/commands/Accounts/Accounts.view.ts#limitResetNotes
  - src/commands/Accounts/Accounts.view.ts#columnsFor
  - src/commands/Accounts/Accounts.view.ts#oldReadingNotes
enforcedBy: []
---

The operator could not read the board, or tell which account a line belonged to. Every account had two or three wrapped lines of session, model, credit, reset and plan text under it.
Each account now has one line. The week or cycle, the session, each model limit, when that week or cycle resets and the time of the reading have the same column in every panel. The name gets its room first and the bar what is left, so a narrow terminal loses the bar and not the name.
A second line appears only for something to act on: a full session and when it is back, a limit reset that expires within 48 hours, credits that expire within a week, no credits left, or, once a reading is too old to rank, why: a limit has reset since, the last read failed, or the account has no live source. A used-up account also names its spare limit resets and credits. Two plain facts still take a line of their own when they do not fit: a cut name, and a model limit too wide for a column.
The plan, credits and limit resets that need no action are only in the JSON report, because the operator chose a second line for action alone. The plan still shows beside a name that several accounts share.
A reading too old to rank keeps its figures in their columns, dimmed, with its age in amber. The JSON report still calls it `unknown` and nothing ranks on it. Before, the row showed the word `unknown` and its figures moved to the detail text, so an account changed shape each time T3 Code fell behind.
An account that only a collector file knows says so once its reading is old, and names what would give it a live reading. It stays on the board: the operator chose that over changing accounts or sign-ins.
Rejected: two-line cards, which are about twice as tall; a table with a detail pane, which hides details behind a keypress; hiding old figures, which empties the board whenever T3 Code falls behind; ranking on them for 30 minutes, which can name an account that has since run out.
