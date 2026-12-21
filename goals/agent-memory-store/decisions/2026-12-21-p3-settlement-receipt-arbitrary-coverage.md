---
title: "Cover settlement receipt codecs with schema-derived properties"
date: 2026-12-21
kind: checkpoint
reversal: "Supersede this checkpoint if codec properties or the scoped SFV4 detector fail"
---

The true SFV4 arbitrary-coverage detector reproduced the settlement test finding across all nine changed package test and support files from the PR merge base. Two schema-derived properties now check 100 samples each: landed receipts preserve every codec field, and binary HoldResolved payloads preserve every field and their journal key. Both properties pass in Node and Bun; the existing SQLite settlement assertions also pass in Bun. The detector is now clear across that scope, and focused root-config lint, Effect policy, compiler, laws and quick package verification pass. No production code, existing assertions, policy or baseline changed; P3 remains open for parent publication.
