import { ByteCount, Line, LineSlice, MalformedLine, ParsedLine } from "@beep/jsonl";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

// decision: tests-prop-array-form
const runs = { arbitrary: fcRuns(100) };
const encoder = new TextEncoder();
const textEncoderByteLength = (text: string): number => encoder.encode(text).length;

const roundTrip = <T, E>(schema: S.Codec<T, E>) => {
  const encode = S.encodeEffect(schema);
  const decode = S.decodeEffect(schema);
  const equivalent = S.toEquivalence(schema);
  return Effect.fnUntraced(function* (value: T) {
    const encoded = yield* encode(value);
    const decoded = yield* decode(encoded);
    assertTrue(equivalent(decoded, value), "decode(encode(x)) is equivalent to x");
    const encoded1 = yield* encode(decoded);
    assert.deepStrictEqual(encoded1, encoded, "encode(decode(encode(x))) reproduces encode(x)");
    return decoded;
  });
};

const errorRoundTrip = <T extends { readonly message: string }, E>(schema: S.Codec<T, E>) => {
  const law = roundTrip(schema);
  return Effect.fnUntraced(function* (error: T) {
    const decoded = yield* law(error);
    assert.strictEqual(decoded.message, error.message, "the message derives from the encodable fields alone");
  });
};

const unterminatedLine = (text: string): LineSlice =>
  LineSlice.make({
    offset: 0,
    end: textEncoderByteLength(text),
    length: textEncoderByteLength(text),
    text,
    terminated: false,
  });

const sameLine = S.toEquivalence(LineSlice);
const UnknownJson = S.fromJsonString(S.Unknown);
const parseJson = S.decodeEffect(UnknownJson);
const stringifyJson = S.encodeEffect(UnknownJson);
const decodeJsonValue = S.decodeUnknownEffect(S.Json);
const sameJson = S.toEquivalence(S.Json);
const HandEditedJsonWhitespace = S.Literals(["", " ", "\t", " \t ", "\r"]);
const isByteCount = S.is(ByteCount);

const laws = {
  byteCount: roundTrip(ByteCount),
  lineSlice: roundTrip(LineSlice),
  parsedLine: roundTrip(ParsedLine),
  malformedLine: errorRoundTrip(MalformedLine),
};

describe("jsonl schema round trips", () => {
  it.effect.prop("ByteCount round-trips", [ByteCount], ([count]) => laws.byteCount(count), runs);

  it.effect.prop(
    "ByteCount admits exactly the non-negative safe integers",
    [S.Union([S.Finite, ByteCount])],
    ([value]) =>
      Effect.sync(() => {
        assert.strictEqual(
          isByteCount(value),
          Number.isSafeInteger(value) && value >= 0,
          "ByteCount is the safe-integer domain: 2 ** 53 is an integer but not a byte count"
        );
      }),
    runs
  );

  it.effect.prop("LineSlice round-trips", [LineSlice], ([line]) => laws.lineSlice(line), runs);

  it.effect.prop("ParsedLine round-trips", [ParsedLine], ([parsed]) => laws.parsedLine(parsed), runs);
});

describe("JsonlError round trips", () => {
  it.effect.prop("MalformedLine", [MalformedLine], ([error]) => laws.malformedLine(error), runs);
});

describe("Line parser fidelity", () => {
  it.effect.prop(
    "parse(stringify(parse(x))) equals parse(x), stringify is idempotent through parse, and parse recovers the value",
    [S.Json, HandEditedJsonWhitespace, HandEditedJsonWhitespace],
    ([value, before, after]) =>
      Effect.gen(function* () {
        const text = `${before}${yield* stringifyJson(value)}${after}`;
        const line = unterminatedLine(text);
        assert.deepStrictEqual(Line.split(text), [line], "a JSON value without a newline is one unterminated line");
        const first = yield* Effect.fromResult(Line.parseResult(line));
        assertTrue(sameLine(first.line, line), "the parsed line keeps its source slice");
        const decodedJsonValue = yield* decodeJsonValue(first.value);
        assertTrue(sameJson(decodedJsonValue, value), "parse recovers the written value");
        const canonical = yield* stringifyJson(first.value);
        const second = yield* Effect.fromResult(Line.parseResult(unterminatedLine(canonical)));
        assert.deepStrictEqual(second.value, first.value, "parse(stringify(parse(x))) equals parse(x)");
        const stringifyJson2 = yield* stringifyJson(second.value);
        assert.strictEqual(stringifyJson2, canonical, "stringify(parse(.)) is idempotent");
        const parsedJson = yield* parseJson(canonical);
        assert.deepStrictEqual(parsedJson, first.value);
      }),
    runs
  );
});
