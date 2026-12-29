---
title: "The great deletion, measured before and after"
date: 2026-12-29
reversal: "The tag pre-great-deletion-2026-12-24 and the history of main hold every deleted file."
kind: checkpoint
---

The tree, counted with Git at the recovery tag and at the commit before the closing pull request:

| Figure | 2026-12-24 | 2026-12-29 |
| --- | ---: | ---: |
| Tracked files | 43,464 | 3,982 |
| Lines of text | 12,158,019 | 815,787 |
| Lines of TypeScript | 3,561,727 | 693,598 |
| Lines of the CLI package | 1,048,094 | 246,333 |
| Workspaces in the lockfile | 219 | 66 |

Hosted checks of pull requests, from green `Check` runs. The first set is 13 first attempts of
22 to 24 December, the second is 14 runs of 29 December. The figures are medians, with the range in
brackets.

| Figure | Before | After |
| --- | ---: | ---: |
| Hosted jobs | 45 | 43 |
| Hosted runner minutes | 220.3 (105 to 323) | 54.9 (48.7 to 59.2) |
| Minutes on our own runners | 18.9 | 4.4 |
| Minutes from start to finish | 24.6 (16.8 to 50.7) | 6.8 (4.4 to 12.7) |

The time fell because there is less to check and because jobs were regrouped. A check that ended has
its ruling in this folder. `Gate`, Secret Scanning and Security decide every merge, and `Gate` is red
when a job it reads is red or missing.

Three things stayed that the first plan wanted gone:

- The fingerprint code in `@beep/jsonc`. `@beep/text` makes stored `occurrence/v1` identifiers with it.
- `ClaimLifecycle`, which the shared-domain README keeps as product language for claims.
- The present place of the law code. Only new law code follows the layout in `docs/architecture.md`.
