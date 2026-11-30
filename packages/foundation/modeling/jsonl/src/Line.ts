/**
 * Synchronous JSON line parsing with UTF-8 byte offsets.
 * @packageDocumentation
 * @since 0.0.0
 */
import { $JsonlId } from "@beep/identity/packages";
import { thunk0 } from "@beep/utils/thunk";
import * as A from "effect/Array";
import { flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { utf8Length } from "./internal/utf8.ts";
import { MalformedLine } from "./JsonlError.ts";
import { LineSlice } from "./LineSlice.ts";

const $I = $JsonlId.create("Line");

/**
 * **Details**
 *
 * `value` is deliberately `unknown`: this layer knows JSON, not envelopes.
 * Validating `event`, `at`, `scope` and the registered payload schema is the
 * envelope layer's job, and keeping the split means a malformed *envelope* and
 * a malformed *line* stay distinguishable failures.
 *
 * **Example** (Inspect a parsed value and its source)
 * ```ts import.meta.vitest name="Inspect a parsed value and its source"
 * import { pipe } from "effect/Function";
 * import { Line } from "@beep/jsonl/Line";
 * import * as A from "effect/Array";
 * import * as O from "effect/Option";
 * import * as Result from "effect/Result";
 * const result = pipe(Line.split('42'), A.head, O.map(Line.parseResult));
 * O.isSome(result) && Result.isSuccess(result.value) && result.value.success.value // => 42
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export class ParsedLine extends S.Opaque<ParsedLine, { readonly brand: unique symbol }>()(
  S.Struct({
    /** Where this line lives in the source. */
    line: LineSlice.pipe(
      $I.annoteKey("ParsedLine.line", {
        description: "Where this line lives in the source.",
      })
    ),
    /** The parsed JSON value — any JSON value, not necessarily an object. */
    value: S.Unknown.pipe(
      $I.annoteKey("ParsedLine.value", {
        description: "The parsed JSON value — any JSON value, not necessarily an object.",
      })
    ),
  }).pipe(
    $I.annoteSchema("ParsedLine", {
      description: "A line that parsed as JSON, paired with the slice it came from.",
      documentation:
        "`value` is deliberately `unknown`: this layer knows JSON, not envelopes.\nValidating `event`, `at`, `scope` and the registered payload schema is the\nenvelope layer's job, and keeping the split means a malformed *envelope* and\na malformed *line* stay distinguishable failures.",
    })
  )
) {}

const isBlank = (line: LineSlice): boolean => Str.isEmpty(Str.trim(line.text));
const decodeJson = S.decodeResult(S.fromJsonString(S.Unknown));

/**
 * Splitting, parsing and corrupt-tail walk-back over JSONL text.
 *
 * **Details**
 *
 * Every operation is total and synchronous: it returns a value for every
 * input, including empty text, torn tails, and text that is not JSONL at all.
 * Nothing here throws — a `JSON.parse` failure becomes a {@link MalformedLine}
 * in the returned `Result`, because a journal is untrusted input and untrusted
 * input fails typed.
 *
 * **Example** (Recover the last valid JSON value)
 * ```ts import.meta.vitest name="Recover the last valid JSON value"
 * import { Line } from "@beep/jsonl/Line";
 * import * as O from "effect/Option";
 * Line.byteLength("😀") // => 4
 * Line.lastValid('42\n{').pipe(O.map((line) => line.value)) // => O.some(42)
 * ```
 *
 * @public
 * @category parsing
 * @since 0.0.0
 */
export const Line = {
  /**
   * Tests whether a source line contains only whitespace, shared by JSON and envelope readers.
   *
   * **Example** (Recognize a blank candidate)
   * ```ts import.meta.vitest name="Recognize a blank candidate"
   * import { Line } from "@beep/jsonl/Line";
   * import * as A from "effect/Array";
   * import * as O from "effect/Option";
   * Line.isBlank(O.getOrThrow(A.head(Line.split(" \t\n")))) // => true
   * ```
   * @category predicates
   * @since 0.0.0
   */
  isBlank,
  /**
   * The UTF-8 byte length of a string.
   *
   * **Details**
   *
   * Exposed because callers doing their own offset arithmetic must measure
   * the same way this module does. `String.length` is a different number for
   * any non-ASCII line.
   *
   * An unpaired surrogate counts as the 3 bytes of U+FFFD, matching what a
   * UTF-8 write actually emits. The offsets therefore stay true to the file
   * even though the character itself cannot survive the round trip — text
   * read back from a UTF-8 journal never contains one.
   *
   * **Example** (Measure encoded bytes)
   * ```ts import.meta.vitest name="Measure encoded bytes"
   * import { Line } from "@beep/jsonl/Line";
   *
   * Line.byteLength("\u{1F600}") // => 4
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  byteLength: utf8Length,

  /**
   * Split text into candidate lines with byte-exact offsets.
   *
   * **Details**
   *
   * Lines are separated by `\n`; a `\r` immediately preceding it is treated as
   * part of the terminator, so CRLF journals split identically to LF ones. A
   * bare `\r` is ordinary content, because only `\n` terminates.
   *
   * A trailing terminator does **not** produce a phantom empty final line, so
   * a well-formed journal yields exactly as many slices as it has entries.
   * Interior blank lines *are* returned — they are real bytes at real offsets,
   * and hiding them would make the offsets lie.
   *
   * Only the final slice can have `terminated: false`.
   *
   * **Example** (Track CRLF byte boundaries)
   *
   * ```ts import.meta.vitest name="Track CRLF byte boundaries"
   * import { Line } from "@beep/jsonl/Line";
   * const slices = Line.split("42\r\ntrue\n");
   * slices[1]?.offset // => 4
   * ```
   *
   * @returns One {@link LineSlice} per candidate line, in source order.
   * @category parsing
   * @since 0.0.0
   */
  split(text: string): ReadonlyArray<LineSlice> {
    if (Str.isEmpty(text)) return A.empty();
    const parts = Str.split(text, "\n");
    const terminatedCount = A.length(parts) - 1;
    const candidates = Str.endsWith("\n")(text) ? A.dropRight(parts, 1) : parts;
    return A.mapAccum(candidates, 0, (offset, raw, index) => {
      const terminated = index < terminatedCount;
      const hadCarriageReturn = terminated && Str.endsWith("\r")(raw);
      const content = hadCarriageReturn ? Str.slice(0, -1)(raw) : raw;
      const length = utf8Length(content);
      const end = offset + length + (terminated ? (hadCarriageReturn ? 2 : 1) : 0);
      return [
        end,
        LineSlice.make({
          offset,
          end,
          length,
          text: content,
          terminated,
        }),
      ];
    })[1];
  },

  /**
   * The byte offset up to which this text has been fully consumed.
   *
   * **Details**
   *
   * This is the offset past the last **terminated** line. An unterminated
   * final line is left unconsumed on purpose: it may be a writer caught
   * mid-append, and re-reading from this offset once the file grows sees the
   * completed line rather than gluing a stale fragment to fresh bytes.
   *
   * **Example** (Resume before an incomplete tail)
   *
   * ```ts import.meta.vitest name="Resume before an incomplete tail"
   * import { Line } from "@beep/jsonl/Line";
   * Line.consumedOffset("42\n{") // => 3
   * ```
   *
   * @returns The resume cursor, in UTF-8 bytes.
   * @category getters
   * @since 0.0.0
   */
  consumedOffset(text: string): number {
    return pipe(
      Line.split(text),
      A.last,
      O.map((last) => (last.terminated ? last.end : last.offset)),
      O.getOrElse(thunk0)
    );
  },

  /**
   * The text of every non-empty record, split on `\n` with every other byte kept.
   *
   * **Details**
   *
   * Unlike {@link Line.split}, a `\r` before the terminator stays in the
   * record and no offsets are computed. A journal that rewrites the records it
   * read, or compares them as strings, therefore round-trips the file byte for
   * byte. Whitespace-only lines are kept so a reader that counts undecodable
   * records still counts them; only empty lines are dropped.
   *
   * **Example** (Read the records of a journal)
   * ```ts import.meta.vitest name="Read the records of a journal"
   * import { Line } from "@beep/jsonl/Line";
   *
   * Line.records('{"n":1}\n\n {"n":2}\r\n{') // => ['{"n":1}', ' {"n":2}\r', "{"]
   * ```
   *
   * @returns The records in source order, the unterminated tail included.
   * @category parsing
   * @since 0.0.0
   */
  records: (text: string): ReadonlyArray<string> => A.filter(Str.split(text, "\n"), Str.isNonEmpty),

  /**
   * Frame records as journal text: each record followed by `\n`.
   *
   * **Details**
   *
   * No records frame to the empty string, so appending the result never adds a
   * blank line.
   *
   * **Example** (Frame two records)
   * ```ts import.meta.vitest name="Frame two records"
   * import { Line } from "@beep/jsonl/Line";
   *
   * Line.frame(['{"n":1}', '{"n":2}']) // => '{"n":1}\n{"n":2}\n'
   * ```
   *
   * @returns The text to write or append.
   * @category encoding
   * @since 0.0.0
   */
  frame: (records: ReadonlyArray<string>): string => A.join(A.map(records, Str.concat("\n")), ""),

  /**
   * Frame records behind a leading `\n` that ends any torn tail.
   *
   * **Details**
   *
   * A writer that may append after a crashed writer's unterminated record
   * starts with a line break, so its first record never joins the fragment.
   * The cost is one empty line per append when the tail was whole, which
   * {@link Line.records} drops on read. Use {@link Line.frameAppend} when the
   * current text is at hand and the empty line should be avoided.
   *
   * **Example** (Append behind a break)
   * ```ts import.meta.vitest name="Append behind a break"
   * import { Line } from "@beep/jsonl/Line";
   *
   * Line.frameAfterBreak(['{"n":1}']) // => '\n{"n":1}\n'
   * ```
   *
   * @returns The text to append; the empty string for no records.
   * @category encoding
   * @since 0.0.0
   */
  frameAfterBreak: (records: ReadonlyArray<string>): string =>
    A.isReadonlyArrayEmpty(records) ? Str.empty : `\n${Line.frame(records)}`,

  /**
   * Frame records to append after `existing`, ending an unterminated tail first.
   *
   * **Details**
   *
   * A leading `\n` is added only when `existing` is non-empty and does not end
   * in one, so the appended records always start on their own line and a whole
   * file gains no blank line.
   *
   * **Example** (Close an unterminated tail before appending)
   * ```ts import.meta.vitest name="Close an unterminated tail before appending"
   * import { Line } from "@beep/jsonl/Line";
   *
   * Line.frameAppend('{"n":1}', ['{"n":2}']) // => '\n{"n":2}\n'
   * ```
   *
   * @param existing - The current file text.
   * @returns The text to append; the empty string for no records.
   * @category encoding
   * @since 0.0.0
   */
  frameAppend: (existing: string, records: ReadonlyArray<string>): string =>
    A.isReadonlyArrayEmpty(records)
      ? Str.empty
      : Str.isEmpty(existing) || Str.endsWith("\n")(existing)
        ? Line.frame(records)
        : `\n${Line.frame(records)}`,

  /**
   * Parse one candidate line's JSON.
   *
   * **Details**
   *
   * Any JSON value succeeds — objects, arrays and scalars alike. This layer
   * does not know what an envelope is.
   *
   * **Example** (Parse one candidate line)
   *
   * ```ts import.meta.vitest name="Parse one candidate line"
   * import { Line } from "@beep/jsonl/Line";
   * import * as A from "effect/Array";
   * import * as O from "effect/Option";
   * import * as Result from "effect/Result";
   * const line = O.getOrThrow(A.head(Line.split("42")));
   * Result.map(Line.parseResult(line), (parsed) => parsed.value) // => Result.succeed(42)
   * ```
   *
   * @param line - A slice from {@link Line.split}.
   * @returns The {@link ParsedLine}, or a {@link MalformedLine} carrying the
   *   slice so the caller can locate the damage and decide whether an
   *   unterminated line is a torn tail worth waiting for.
   * @category parsing
   * @since 0.0.0
   */
  parseResult(line: LineSlice): Result.Result<ParsedLine, MalformedLine> {
    return decodeJson(line.text).pipe(
      Result.map((value) => ParsedLine.make({ line, value })),
      Result.mapError(() => MalformedLine.make({ line }))
    );
  },

  /**
   * Parse every non-blank line, reporting failures rather than dropping them.
   *
   * **Details**
   *
   * There is deliberately no "valid lines only" variant. A hole in the middle
   * of a journal is information — it means a line was written that no reader
   * can interpret — and whether that is tolerable is the caller's decision,
   * not this module's. Filter the `Result`s yourself and the choice stays
   * visible at the call site.
   *
   * Whitespace-only lines are skipped rather than reported: they carry no
   * information to lose, and reporting them would make a hand-edited journal
   * look corrupt.
   *
   * **Example** (Retain malformed interior lines)
   *
   * ```ts import.meta.vitest name="Retain malformed interior lines"
   * import { Line } from "@beep/jsonl/Line";
   * import * as A from "effect/Array";
   * import * as Result from "effect/Result";
   * A.map(Line.parseAll("42\nbad\ntrue\n"), Result.isSuccess) // => [true, false, true]
   * ```
   *
   * @returns One `Result` per non-blank line, in source order.
   * @category parsing
   * @since 0.0.0
   */
  parseAll(text: string): ReadonlyArray<Result.Result<ParsedLine, MalformedLine>> {
    return pipe(Line.split(text), A.filter(P.not(isBlank)), A.map(Line.parseResult));
  },

  /**
   * Walk back from the end to the last line that parses.
   *
   * **Details**
   *
   * This is the whole read path for a snapshot-style journal, where the
   * current state *is* the last valid line: a session killed mid-append leaves
   * a partial final line, and the walk-back steps over it — and over any
   * number of malformed or blank trailing lines — to the last line that means
   * something.
   *
   * Parsing stops at the first success, so the cost is proportional to the
   * damage at the tail rather than to the age of the file.
   *
   * **A torn tail is only detectable when its fragment fails to parse.**
   * Every strict prefix of a JSON *object* is invalid JSON, so a truncated
   * `{"event":"unlinked"}` is always caught. A truncated *scalar* is not:
   * `42` cut mid-write leaves `4`, which parses cleanly as a different value.
   * The JSON layer cannot close that hole — the envelope layer can, because
   * `4` is not an envelope, which is one more reason the envelope is the
   * package's contract rather than an option. Check `LineSlice.terminated` on
   * the result when it matters.
   *
   * **Example** (Recover from a torn object tail)
   *
   * ```ts import.meta.vitest name="Recover from a torn object tail"
   * import { Line } from "@beep/jsonl/Line";
   * import * as O from "effect/Option";
   * Line.lastValid("42\n{").pipe(O.map((parsed) => parsed.value)) // => O.some(42)
   * ```
   *
   * @returns The last parseable line, or `O.none()` if none parses.
   * @category parsing
   * @since 0.0.0
   */
  lastValid: (text: string): O.Option<ParsedLine> =>
    pipe(
      Line.split(text),
      A.findLast(flow(O.liftPredicate(P.not(isBlank)), O.flatMap(flow(Line.parseResult, Result.getSuccess))))
    ),
};

/**
 * The shape of the {@link Line} namespace: its pure, synchronous line
 * operations.
 *
 * **Details**
 *
 * Upstream declares `Line` as a class of static methods, which exports both a
 * value and a type under the name. The port keeps `Line` a plain object and
 * names its shape here so the export keeps both facets (D2).
 *
 * @see {@link Line} for the operations themselves.
 * @category type-level
 * @since 0.0.0
 */
export type Line = typeof Line;
