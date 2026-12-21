---
title: "Owned non-directory fixtures skip without hiding kept failures"
date: 2026-12-21
kind: checkpoint
lane: "feat/prunable-seam-1b-test-readers-20261221"
reversal: "Restore exists-only enumeration and the combined fixture generators, reintroducing the reviewed owned-file error and introduced Fallow complexity."
---

The shared directory guard checks stat type before recursive reads. Owned file replacements and missing owned directories skip, while kept required or descendant inputs and undeclared paths remain strict. Six new actual-guard cases preserve prior mixed, nested, glob and independent-proof controls. Scoped Fallow audit and health reproduced two introduced test-generator complexity findings; workspace/content setup and declaration encoding were separated without baseline edits. Both corrected reports have zero findings. Affected tests passed 155/155 plus census 73/73; quick repo-cli lint/check and scoped Effect/Vitest lint passed. Draft #3797 remains on its published head while this correction is held locally for coordinated integration. Later seams remain open.
