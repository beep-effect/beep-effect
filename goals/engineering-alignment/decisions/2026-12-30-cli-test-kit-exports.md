---
title: Name the CLI test kits in the source export map
date: 2026-12-30
reversal: Restore the source test wildcard and regenerate the TypeScript and Vitest aliases.
---

Name each of the 18 existing test kits so that adding a source file cannot
create a new import path by accident. Keep the published test paths blocked.
Check that Node resolves each kit to the same file and rejects an undeclared
kit. The command modules have separate example and test consumers, so this
change leaves command resolution alone.
