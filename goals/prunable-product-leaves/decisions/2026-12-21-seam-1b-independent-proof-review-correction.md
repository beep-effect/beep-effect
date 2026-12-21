---
title: "Independent bootstrap and index proofs survive a pruned pilot"
date: 2026-12-21
kind: checkpoint
lane: "feat/prunable-seam-1b-test-readers-20261221"
reversal: "Recombine the tests, restoring the reviewed risk that a pilot skip aborts independent proofs."
---

Fixed the P2 review finding on the first test-reader head: the 20 portfolio-index permutations and minimal bootstrap compiler zero-write proof now run as unconditional tests. Only pilot snapshot and adoption assertions retain the pilot guard. Isolated declared-pruned and declared-owned fixtures record that pilot skip and still execute both independent proof helpers. Bootstrap 33/33, census 73/73 and repo-cli quick package verification passed. Public evidence: research/2026-12-21-seam-1b-test-readers.md. Parent owns fresh review and integration; later seams and final rehearsal remain open.
