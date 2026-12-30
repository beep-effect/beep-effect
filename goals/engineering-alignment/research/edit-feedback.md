# TypeScript edit feedback

On base `a1e1c112d71`, hook SHA-256
`2474438249d54581a3f5e38dbf70f680ae9379d2a8195059d90f30d826422be8`,
run `.claude/hooks/edit-feedback.test.sh` and
`.claude/hooks/edit-feedback.bench.sh` from the checkout root.

| File | Bytes | First run | Next 20 runs, p95 | Peak RSS in KiB |
| --- | ---: | ---: | ---: | ---: |
| Intake Docket.test.ts | 8954 | 0.64 s | 0.81 s | 230272 |
| CLI Quality.command.ts | 75245 | 1.02 s | 0.9 s | 289324 |

Each sample started fresh hook processes. GNU time measured the pending
Write transformation with one extra newline, JSON transfer and read-only
post-write diagnostics against the matching original file. The p95 is the
19th sorted repeat. RSS is the largest process high-water mark across the
21 samples per file. All samples ran formatting and lint. Diagnostics are
allowed, stale or incomplete results fail the benchmark.

The fixture script exercised repeat formatting, extra terminators, side-effect
import order, a competing writer during formatting, a shadow file replacing
the original with identical bytes, in-place changes, deletion, stale Write
input, symlinks, lint failures, skipped inputs, locations and repair messages.
It checked the staged tree and neighboring file remained intact.

These timings exclude editor dispatch and the editor's own write. The OS
page cache was not flushed. Live client handling of a race at the editor's
write still needs independent verification. The hook has no disk write
fallback for clients without a revision-aware editing operation.
