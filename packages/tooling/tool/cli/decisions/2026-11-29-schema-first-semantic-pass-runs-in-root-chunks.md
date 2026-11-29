---
title: The schema-first semantic pass builds one program per 500-root chunk and releases it before the next
date: 2026-11-29
reversal: In scanSchemaFirstInventory, add every semantic root to one project and scan its getSourceFiles() in a single pass (drop the A.chunksOf loop, scanSemanticChunk and both releaseRetiredSemanticChunk calls); raise semanticChunkRootBudget to trade memory back for CPU without removing the chunks.
governs:
  - src/commands/Lint/internal/SchemaFirstScan.ts#scanSchemaFirstInventory
  - src/commands/Lint/internal/SchemaFirstScan.ts#scanSemanticChunk
  - src/commands/Lint/internal/SchemaFirstScan.ts#scanSemanticSourceFile
  - src/commands/Lint/internal/SchemaFirstScan.ts#releaseRetiredSemanticChunk
enforcedBy:
  - test/schema-first-semantic-chunks.test.ts#forces a full collection then a heap shrink through the runtime heap
---

`beep lint schema-first` needs the type checker across files: its detectors expand property and heritage types imported from other modules. It used to add all 5,879 semantic roots to one ts-morph project, so one program held every root and its whole dependency closure, and the full-repo check peaked at 9.8-10.6 GB RSS. The semantic pass now walks the path-sorted roots in contiguous chunks of 500. Each chunk gets a fresh project with only its roots added; imports still resolve on demand through the same compiler options, so a type imported from another chunk's package is read from its source or declaration file exactly as before. Before each chunk and after the last one, `releaseRetiredSemanticChunk` waits for the next macrotask and runs `Bun.gc(true)` and `Bun.shrink()`. Without the shrink, Bun keeps freed pages resident and RSS climbs to the high-water mark of every chunk. The per-file step is `Effect.fnUntraced`, because the traced `Effect.fn` span kept the last `SourceFile` argument, and through it the finished chunk's whole program, alive into the next chunk.

`Bun.shrink()` is marked `@deprecated` in bun-types with no replacement, so the call carries a `typescript/no-deprecated` directive. It stays because every measurement above includes it. A probe of `Bun.gc(true)` alone was planned and skipped under host load, and the earlier gc-only runs predate the `Effect.fnUntraced` fix, so they do not show whether the collection alone returns the pages. Drop the shrink and the directive once Bun ships a successor, or once a full-repo run with `Bun.gc(true)` alone holds the same peak.

Output is unchanged: on the full repo the check-mode output (including `--report-scanned-files`) is byte-identical to the single-program scan, as are the `--write --admit-parity-backlog` inventory and the exit code. LiteralKit const-assertion violations are now listed in file, line and argument order. Before, they followed ts-morph's directory-depth order, which per-chunk projects cannot reproduce.

Measured on 2026-11-29 with `nice -n 19 /usr/bin/time -v`, full repo: one program, 9.82 GB / 146 s user / 2:38 wall in check mode and 10.14 GB / 2:04 in write mode; 500-root chunks, 5.74 GB / 316 s / 3:00 in check mode and 5.82 GB / 303 s / 2:59 in write mode (host load 66-110), with 6.53 GB / 388 s / 4:52 on an earlier run at load 100-145; 250-root chunks, 5.47 GB / 504 s / 5:21. Each program re-parses and re-checks its shared closure (effect, `@beep/schema`, the `@types` set), so CPU grows with the chunk count. Peak follows the largest closure: the apps chunk loads about 22,000 files (Next.js, Electron and Storybook types), and the infra packages about 9,000 each (AWS and alchemy types). 500 roots costs about 2.2x the CPU for a peak about 40% lower; 250 roots saves a little more memory for 3.4x the CPU.

Rejected: one program per workspace owner (184 programs, each with a 1,500-2,300-file shared closure: 9-13 minutes, and still 7.9-8.9 GB because RSS was never handed back); chunks without the forced collection and shrink (9.46 GB at 1,000 roots); a child process per chunk, which isolates memory too but adds a CLI start per chunk and a serialized result protocol, when an in-process release now returns the heap to about 150 MB after every chunk; one DocumentRegistry shared across chunk projects, which would keep every chunk's node_modules ASTs, the bulk of each program's heap.
