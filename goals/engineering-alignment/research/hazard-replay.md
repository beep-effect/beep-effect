# Replay order and hazard preservation

The Review host test in `test/VerdictJournal.test.ts` imports four synthetic
JSONL prefixes into separate SQLite journals. It checks the whole event
sequence, winning source position, open queue, batch lock and exported bytes
for each prefix.

| Append | Batch | Judgment time | Revision | Row | Winner position | Open | A locked |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | A | 300 | 1 | right | 1 | no | no |
| 2 | A | 200 | 2 | wrong | 1 | no | no |
| 3 | B | 300 | 1 | partly | 3 | yes | no |
| 4 | A | 300 | 3 | right copied at lock time 400 | 3 | yes | yes |

Run `bunx --bun vitest run test/VerdictJournal.test.ts -t 'keeps append order'`
from `packages/review/host`. Repeat without `--bun` for Node SQLite.

For a negative control, temporarily sort the verified rows ascending by
`event.judgment.recordedAt` in `prepareVerdictSegments` before planning.
On the two-row prefix the log assertion saw revision 2 first instead of
revision 1. Checking the winning time alone would miss this change. Restoring
source order passed all four prefixes on Bun and Node. The recovery integration
suite also passed on both runtimes.

The CLI test in `test/doctest.test.ts` exercises the marker and assertion
rewrite together. It checks the entire function suffix, including both
hazard lines, and analyzes the output again. The lint rules package runs
`test/hazard-comments.test.ts` and `test/comment-grammar.test.ts` for placement,
marker grammar and diagnostics.
