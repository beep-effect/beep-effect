---
title: "A replacement parser is proven on our own files"
date: 2026-12-25
reversal: "Add the fixture suites back to the exit criterion of P8 before the old parsers are deleted"
---

Question: what must a replacement prove before an in-house parser is deleted?

Answer: the same results on every tracked file, version range and glob pattern
the repository uses, and all 14 golden fingerprint digests unchanged. Each
difference we accept is written down in this folder. The large fixture suites go
with the old parsers.

Rejected: matching every fixture; checking the digests only.
