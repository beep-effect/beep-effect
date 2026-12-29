---
title: Only repository administrators may bypass the rules of main
date: 2026-12-29
reversal: Add the Integration actor 5309624 with bypass mode always to bypassActors again, and to the live ruleset 10240248.
governs:
  - src/Production.ts#productionConfig
enforcedBy:
  - test/Census.test.ts#main ruleset, in the shape GitHub stores it
---

Benjamin ruled that the GitHub App of the orchestrator loses its bypass. It stood on the list so that it could merge while required checks were red. Gate now judges every check a merge needs, and nobody but Benjamin merges while the checks themselves are broken. The App still merges a pull request whose required checks are green, like any other writer.
