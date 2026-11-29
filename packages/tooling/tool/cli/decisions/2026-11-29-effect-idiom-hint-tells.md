---
title: Effect idiom hints fire only on two declaration-name tells that both blind judges put at 75% precision or more
date: 2026-11-29
reversal: Add a row to EFFECT_IDIOM_TELLS in src/commands/EffectIdioms/EffectIdiomHints.model.ts once a re-measured tell clears both judges at 75% over at least ten samples, or empty the table to silence the effect scanner while the schema scanner keeps running.
governs:
  - src/commands/EffectIdioms/EffectIdiomHints.model.ts#EFFECT_IDIOM_TELLS
  - src/commands/EffectIdioms/EffectIdiomHints.ts#effectIdiomHintsOfParse
  - src/commands/EffectIdioms/EffectIdioms.hook.ts#effectIdiomScanner
  - src/commands/IdiomHints/IdiomHints.hook.ts#IDIOM_HINT_SCANNERS
enforcedBy:
  - test/effect-idiom-hints.test.ts#names only curated, installed Effect modules that the repo has not overlaid
  - test/effect-idiom-hints.test.ts#names exports the installed module ships
  - test/effect-idiom-hints.test.ts#stays quiet when the file already imports a quieting module
  - test/effect-idiom-hints.test.ts#scopes an Edit to the fragment it wrote
  - test/effect-idiom-hints.test.ts#leads its keys with the scanner id
---

The effect idiom scanner hints a just-written function, `const` function, class or method whose name matches one of two tells: `number-helpers` (`clamp`, `between`, `sum`, `average` and kin → `effect/Number`) and `escape-regexp` (`escapeRegExp` and kin → `RegExp.escape`). A tell stays silent in a file that already imports the module it names (and, for `number-helpers`, `effect/Array`), because such a file is already Effect-shaped and the measurement suppressed those matches too. It is advisory, runs in the same `PostToolUse` process as the schema idiom scanner (`.claude/hooks/idiom-hints.sh`, one parse per edit), and remembers each hint by `(session, file, "effect-idiom", name, tell)`, so a declined hint is not repeated. A tell never names a module the `@beep/*` overlay (`BEEP_MODULE_OVERLAY`) has given a repo home; a test checks that, and that every suggested export exists in the installed module.

Reason: two blind judges in separate sessions (Opus 5.5 and Codex `gpt-6.2-sol` medium) labelled the same samples with the same rubric, neither seeing the other's labels or the row a sample came from. The sample came from this repo's `packages/**` and `apps/**` and the `.repos/t3code` and `.repos/opencode` checkouts, excluding tests, generated files, declarations and files already importing a suggested module; up to 15 matches per row were drawn with a fixed seed. Round one measured 61 candidate rows (51 declaration-name, 10 use-site syntax): 29 rows matched fewer than ten times (five never matched) and stayed silent unjudged, and 452 samples covered the other 32. Only `number-helpers` (Opus 93%, Codex 100%) and `escape-regexp` (100%, 87%) cleared 75% for both judges. The closest misses were `base64-global` (87%, 67%), `reduce-into-object` (60%, 87%), `math-max-spread` and `retry-loop` (47%, 80%), `digest` (20%, 73%) and `dedupe` (55%, 64%); broad names failed on collisions, such as `retry` (7%, 13%: mostly UI refresh callbacks) and `timeout` (0%, 53%: debounce timers). Round two re-measured six refined rows on fresh matches: a name plus a body shape (`sleep` with `new Promise` and `setTimeout`, `chunk` with `slice`, `dedupe` with `new Set`) and use-site calls split by encoding (Base64, Base64URL, Buffer hex). `chunk` and `dedupe` matched fewer than ten times; `base64url` (87%, 73%), `base64-std` (67%, 53%), `hex-buffer` (40%, 60%) and `sleep-timer` (40%, 60%) missed, because Buffer and `atob` decode leniently where the Effect decoders are strict, and many hits were constant DER-prefix literals or test doubles. No row reached the 95% bar for a hard gate, so none was promoted.

Rejected: use-site syntax tells (`.sort` comparators, `localeCompare`, `split("\n")`, `encodeURIComponent`, `performance.now`), at 0-40% for at least one judge; broad declaration names without a body shape, which collide with UI callbacks, state-machine transitions and protocol types; a third refinement round, which would fit the patterns to the samples already judged; and promoting any row to a Biome or GritQL gate, which needs 95% from both judges.
