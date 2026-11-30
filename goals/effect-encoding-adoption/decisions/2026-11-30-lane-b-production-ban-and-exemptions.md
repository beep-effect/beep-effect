---
title: "fflate, saxes and fast-xml-validator are banned in production source by a GritQL rule"
date: 2026-11-30
lane: "feat/encoding-lane-b-archives-xml"
reversal: "Delete rules/no-replaced-archive-xml-imports.grit, its registry entries and its biome.jsonc override."
---

The noRestrictedImports deny table from #3681 bans fast-xml-parser and tar in every file, tests included, and an oracle suite gets an allowlist override; the @beep/schema/Xml allowlist moved from src/Xml.ts to test/Xml.differential.test.ts. fflate, saxes and fast-xml-validator stay test fixture builders and oracles, so a table row would ban them in tests too; @beep/lint-rules no-replaced-archive-xml-imports bans them in packages/**/src/**, apps/**/src/** and apps/**/server/** instead. Three files are outside its scope: Models.locator.service.ts, a U site; Library.evidence.ts, where #3681 kept SyntaxValidator in front of its effect/encoding/Xml decode; and DocText.service.ts, which keeps fflate and saxes (2026-11-30-lane-b-doctext-stays-on-fflate-and-saxes.md). #3681 also moved the tar and fast-xml-parser sites this lane had planned (FreeLawProject, the cache pilot archive readers, CiCachePilotInputs, the Quality README table, and Knowledge.service, a U site), so main's versions stand and this lane carries no differential test for them. Rejected: a second noRestrictedImports override for production source, which must restate the 50-row table and which the deny-table test rejects as an undeclared allowlist.
