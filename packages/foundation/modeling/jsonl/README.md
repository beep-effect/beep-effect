# @beep/jsonl

JSON Lines text as values: `Line` splits a journal into lines, gives every line
its UTF-8 byte offset, parses each line on its own and walks back over a torn
tail to the last valid one. Everything is synchronous and `Result`-based, so a
hook script reads the current state of a journal without an Effect runtime. The
package does no file work: callers keep their own open, read, write and fsync.

## Usage

Read the last valid value from journal text:

```ts
import { Line } from "@beep/jsonl";
import * as O from "effect/Option";

const state = Line.lastValid('{"count":1}\n{');
state.pipe(O.map((parsed) => parsed.value)); // O.some({ count: 1 })
```

## Exports

| Export | Purpose |
| --- | --- |
| `Line` | Splits, parses and frames JSONL text: `split`, `parseResult`, `parseAll`, `lastValid`, `consumedOffset`, `records`, `frame`, `frameAfterBreak`, `frameAppend`, `byteLength` and `isBlank`. |
| `ParsedLine` | One line that parsed as JSON, with the slice it came from. |
| `LineSlice` | One candidate line: its text, its byte range and whether a newline ended it. |
| `ByteCount` | Non-negative integer schema for UTF-8 offsets and lengths. |
| `MalformedLine` | Typed failure for a line that is not valid JSON. |

A reader decides what a corrupt line means: `parseAll` returns one `Result` per
line and `lastValid` skips lines that do not parse. A bare `\r` is content. The
`\r` of a `\r\n` pair is part of the terminator. Every offset counts UTF-8
bytes, never UTF-16 code units, so a caller can store it as a file cursor.

## Focused validation

Run from the repository root:

```sh
bun run beep quality package-verify @beep/jsonl
```

Marked pure JSDoc fences (`ts import.meta.vitest`) run through the shared
`@effect/doctest` plugin when `BEEP_VITEST_DOCTEST=1`.

## Port notes

### Attribution

- Upstream package: `@effected/jsonl` 0.9.0 (version from upstream
  `packages/jsonl/package.json`; a private package), by C. Spencer Beggs.
- Upstream commit: `af7566a9da2eff169cb74955efcc5ede1e5de9f8` of the `effected`
  monorepo.
- License: MIT. [LICENSE](./LICENSE) keeps the upstream MIT text and notice
  and adds the beep-effect copyright line.
- Vendored notices: none. Upstream ships no third-party engine.

### Differences from upstream

- `Line` is a const object of functions instead of a class with statics, so
  `new Line()` and `instanceof Line` do not work.
- `LineSlice` and `ParsedLine` are branded `S.Opaque` schemas over plain
  structs: values are plain objects, built with `X.make(...)`. Test membership
  with `S.is(X)`.
- `Line.isBlank` and the `ByteCount` schema are additions.

### Deviations

1. **Byte counts are never negative.**
   - Test: `Helpers.test.ts` ("rejects invalid byte positions and lengths").
   - Upstream: `LineSlice` constructs with negative or fractional numbers.
   - Here: offsets and lengths are `ByteCount`, so -1, 1.5, NaN and Infinity
     fail at construction.
2. **Error names carry the package identity.**
   - Test: `ErrorDeviations.test.ts` (D24).
   - Upstream: `name`, `String(error)` and the first line of `Cause.pretty` use
     the tag: `MalformedLine: JSONL malformed line at byte offset 12`.
   - Here: they use the `$JsonlId` identity:
     `@beep/jsonl/JsonlError/MalformedLine: JSONL malformed line at byte offset 12`.
     `_tag` and the message text are unchanged.
3. **`message` is an own field.**
   - Test: `ErrorDeviations.test.ts` (D25).
   - Upstream: `message` is a prototype getter.
   - Here: `message` is an own enumerable field, initialized after the schema
     fields. It appears in `Object.keys` and in `JSON.stringify(error)`.
   - Reason: under Bun an `Error.prepareStackTrace` hook that reads `message`
     runs during base construction, before a getter can read the schema fields,
     and upstream's getter then throws.

## Provenance

Ported from upstream `@effected/jsonl` (MIT, C. Spencer Beggs).
[LICENSE](./LICENSE) carries both the beep-effect and the upstream copyright
notices. [KNOWLEDGE.md](./KNOWLEDGE.md) carries the upstream knowledge bundle
verbatim.
