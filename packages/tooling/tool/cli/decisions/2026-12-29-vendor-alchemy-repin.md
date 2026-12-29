---
title: An Alchemy repin keeps the previous pin until the new one passes the check
date: 2026-12-29
reversal: Delete the repin subcommand and move pins by hand; the check still proves whatever a hand-made pin wrote.
governs:
  - src/commands/Vendor/internal/AlchemyRepin.ts#alchemyRepin
  - src/commands/Vendor/internal/AlchemyUpstream.service.ts#AlchemyUpstream
enforcedBy:
  - test/vendor-alchemy.test.ts#repin
---

The closure is the set of Alchemy and Distilled packages the repository's manifests already ask for. A package that the Alchemy commit did not build comes from the Distilled commit pinned by `submodules/distilled` at that commit. A package that neither commit built stops the repin.

- It refuses to start while a file it rewrites has uncommitted changes. It refuses a download whose SHA-256 differs from the one its address names.
- It snapshots every file it rewrites. On any failure, from download to the check, it puts each file back, runs `bun install --frozen-lockfile` so `node_modules` matches the restored lock, and prints how to undo by hand. When putting a file back fails, its last message says the files are not back.
- Repinning the commit the repository is already on, under the Bun version that wrote the pin, keeps the pin's date and writes no change, which shows the archives are reproducible.
