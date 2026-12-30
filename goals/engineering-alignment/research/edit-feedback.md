# TypeScript edit feedback

On base `a1e1c112d71`, hook SHA-256
`17213480da5e24dd693e2ed253ae71777413ef28bf82e144ee7c286287bdcc31`,
run `.claude/hooks/edit-feedback.test.sh` and
`.claude/hooks/edit-feedback.bench.sh` from the checkout root.

| File | Bytes | First run | Next 20 runs, p95 | Peak RSS in KiB |
| --- | ---: | ---: | ---: | ---: |
| Intake Docket.test.ts | 8954 | 0.63 s | 0.87 s | 230944 |
| CLI Quality.command.ts | 75245 | 0.88 s | 0.92 s | 272184 |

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
