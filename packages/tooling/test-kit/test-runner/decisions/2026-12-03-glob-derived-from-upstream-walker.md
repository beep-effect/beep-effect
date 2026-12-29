---
title: The engine's glob is FileSystem.make's derived walker, never a private one
date: 2026-12-03
reversal: Restore a private glob walker in src/internal/volume.ts and pass it to FileSystem.make as `glob`, then pin it against the node adapter in the parity suites.
governs:
  - src/internal/volume.ts#toFileSystem
  - src/internal/faults.ts#wrapFaulty
  - src/internal/faults.ts#wrapFaultyDerivingGlob
enforcedBy: []
---

memfs stands in for the node adapter, and from effect 4.2.0 the node adapter gets no glob of its own: `FileSystem.make` derives it from `readDirectoryEntries` and `stat` with the walker in effect's internal/glob.ts. memfs supplies the same two primitives and lets `make` derive glob, so both run one walker over two volumes and agree by construction: `PathFilter.Input` patterns, case-sensitive wildcards, literal names looked up through `stat` (folded on a case-insensitive volume, returned in the pattern's spelling), the root never a result, a missing root matching nothing, and read failures at the root propagating.
The private walker was deleted with its brace expander and its coverage tests. It implemented the 4.1 pattern-and-`exclude` signature, folded wildcards on a case-insensitive volume, and returned `.` for `**`, so it disagreed with the 4.2.0 adapter.
A faulted handle built with `options.faults` (`wrapFaultyDerivingGlob`) re-derives glob from the intercepted core, so a fault on `stat`, `readDirectoryEntries` or `readLink` reaches its glob as an OS failure would; a fault registered on `glob` itself still wins. `wrapFaulty`, behind `makeFaulty` and `layerFaulty`, wraps an arbitrary filesystem and intercepts that filesystem's own `glob`, so a hand-built `glob` override is kept.
Rejected: porting the 4.2.0 walker into the engine, which copies upstream code for no behaviour the derived member lacks and drifts on every bump.
