---
title: Line framing stays its own code instead of effect/encoding/Ndjson
date: 2026-11-29
reversal: Rebuild Line.split and Line.records on Ndjson.decodeString once Ndjson offers a tolerant mode with byte offsets, and keep the existing Line tests as the oracle.
governs:
  - src/Line.ts#Line
enforcedBy: []
---

Goal `effect-encoding-adoption` asks for `@beep/jsonl` framing to be rebuilt on `effect/encoding/Ndjson` only where behaviour is identical. It is identical nowhere. Ndjson is a streaming `Channel` that fails the whole stream at the first line that is not JSON, ends a line at a bare `\r`, and reports no byte offsets. `Line` is synchronous so hook scripts can read a journal with no runtime, returns one `Result` per line so a reader decides what a corrupt line means, treats a bare `\r` as content, and gives every slice its UTF-8 byte offset for resume cursors.
`Line.records`, `Line.frame`, `Line.frameAfterBreak` and `Line.frameAppend` give journal writers and readers outside this package one framing source. They are pure, so the callers keep their own open, write, mode and fsync calls in the same order.
Rejected: framing through Ndjson with a recovery wrapper, which would change torn-tail and corrupt-line behaviour; an Effect append helper here, which would move every caller's IO and fsync ordering.
