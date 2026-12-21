---
title: "Directory guards preserve kept unexpected burst entries"
date: 2026-12-21
kind: checkpoint
lane: "feat/prunable-seam-1b-test-readers-20261221"
reversal: "Restore the file-only burst guard, reintroducing the reviewed kept-third-entry blind spot."
---

Fixed the second P2 review finding: a shared directory guard includes the directory, every discovered descendant, required inputs and literal kept paths. Burst retirement and pilot snapshots both use it. Nine isolated tests exercise the actual guard, including the kept third launcher, nested and glob-kept descendants, missing literal kept input, valid owned replacement, declared absence and undeclared absence. Checkout 45/45, runner security 71/71 and bootstrap 33/33 passed serially together (149); census 73/73 and quick repo-cli lint/check passed. Public evidence: research/2026-12-21-seam-1b-test-readers.md. Parent owns fresh review and integration; later seams remain open.
