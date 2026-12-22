---
title: "Reuse the observation query-plan decoder in tests"
date: 2026-12-21
kind: checkpoint
reversal: "Supersede this checkpoint if the root-config lint or observation regression fails"
---

Root-config Oxlint reproduced inline query-plan schema compilation in the observation regression. The named schema and compiled decoder now live at module scope; the query, row count, index-plan and lineage assertions are unchanged. Root-config Oxlint passes across all 23 changed package source and test files. The focused SQLite suite passes six tests with full observation implementation coverage; scoped laws, test policy, Effect compilation and quick package verification pass. P3 remains open for hosted verification and parent publication.
