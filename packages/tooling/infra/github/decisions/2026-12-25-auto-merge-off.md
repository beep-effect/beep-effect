---
title: GitHub auto-merge is off for beep-effect
date: 2026-12-25
reversal: Set allowAutoMerge back to true in the production config and allow_auto_merge back to true on the live repository.
governs:
  - src/Production.ts#productionConfig
enforcedBy:
  - test/Census.test.ts#repository settings
---

GitHub's auto-merge lands a pull request as soon as the required checks pass. It does not know the 20-minute review window or the checks that `main` does not require. It was switched on for about 37 pull requests in four weeks from the shared login, and it merged #3961 before that pull request's window ended. Benjamin ruled that it goes off now, ahead of the single Gate check. Pull requests merge through `bun run beep pr merge <n> --head <sha>`.
