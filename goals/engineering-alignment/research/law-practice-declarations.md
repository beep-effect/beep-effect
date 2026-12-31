# Law-practice declaration consumers

Compared with 3f985e44bed, the three package manifests are unchanged.
All 107 edited source files retained their syntax trees and all 557 fenced
examples matched. The 123 normal declaration outputs matched the baseline.
Seven internal files changed in the stripped build.

## Check the export boundary

Create a separate consumer with local copies of the domain, server and
use-cases manifests. For source, point each package's src directory at its
source. Repeat with declaration-only output in place of src, changing the
export targets from .ts to .d.ts and retaining every null entry. Run tsrs
with strict checking, bundler resolution, preserveSymlinks, noEmit and
allowImportingTsExtensions. Check both settings of stripInternal at emit.

| Import | Expected diagnostic |
| --- | --- |
| buildDuckDb from @beep/law-practice-server | None |
| AnswerLogMemory, VerdictLogMemory, ReviewItemStoreMemory and reviewItemStoreMemoryFrom from @beep/law-practice-use-cases/test | None |
| readJsonlLines from @beep/law-practice-server/internal/Jsonl | TS2307 |
| latestRowByItem from @beep/law-practice-use-cases/internal/latestVerdict | TS2307 |
| sqlStringLiteral from @beep/law-practice-server | TS2305 |
| DefectCause from @beep/law-practice-use-cases/test | TS2305 |

All four expected refusals matched in source, normal output and stripped
output. Checking the declarations themselves with skipLibCheck disabled
also exposed two TS2305 errors in the baseline stripped test entry point.
It re-exported AnswerLogMemory and VerdictLogMemory after the compiler
had stripped their definitions. Both now resolve through the existing
test entry point. The internal module paths remain private.

The stricter run also reported ten identical dependency diagnostics in
all four runs, including the baseline. One came from the pinned Alchemy
domain Query declarations and nine from ReadRpcs. This comparison proves
the local export correction. Full dependency declaration checking remains
open in the Alchemy qualification work.
