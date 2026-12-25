import { JsoncCodec } from "@beep/config-file/JsoncCodec";
import { YamlCodec } from "@beep/config-file/YamlCodec";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as jsoncParser from "jsonc-parser";
import { parseDocument } from "yaml";
import { corpusFixtures, corpusText } from "../support/codec-corpus.ts";
import type { ConfigCodec } from "@beep/config-file/ConfigCodec";

const jsoncOracle = (text: string): unknown => {
  const errors: Array<jsoncParser.ParseError> = [];
  const value = jsoncParser.parse(text, errors, { allowTrailingComma: true });
  expect(errors).toEqual([]);
  return value;
};

const yamlOracle = (text: string): unknown => {
  const document = parseDocument(text);
  expect(document.errors).toEqual([]);
  return document.toJS();
};

interface Lane {
  readonly codec: ConfigCodec;
  readonly oracle: (text: string) => unknown;
}

const lanes: Readonly<Record<string, Lane>> = {
  jsonc: { codec: JsoncCodec, oracle: jsoncOracle },
  yaml: { codec: YamlCodec, oracle: yamlOracle },
};

const laneOf = (lane: string): Lane => O.getOrThrow(R.get(lanes, lane));

describe("codec corpus: real repo config files parsed by each codec and compared with its npm reference parser", () => {
  it("holds the frozen corpus for every codec", () => {
    const counts = R.map(lanes, (_, lane) => A.length(A.filter(corpusFixtures, (fixture) => fixture.lane === lane)));
    expect(counts).toEqual({ jsonc: 4, yaml: 5 });
  });

  describe.each(corpusFixtures)("$lane/$name", ({ lane, text }) => {
    it.effect("parses to the oracle's document", () =>
      Effect.gen(function* () {
        const { codec, oracle } = laneOf(lane);
        const parsed = yield* codec.parse(text);
        expect(parsed).toEqual(oracle(text));
      })
    );

    it.effect("round-trips through stringify", () =>
      Effect.gen(function* () {
        const { codec } = laneOf(lane);
        const parsed = yield* codec.parse(text);
        const stringify1 = yield* codec.stringify(parsed);
        const reparsed = yield* codec.parse(stringify1);
        expect(reparsed).toEqual(parsed);
      })
    );
  });

  it.effect("keeps a plain multi-line scalar whose continuation line starts with a quote", () =>
    Effect.gen(function* () {
      const parsed = yield* YamlCodec.parse(corpusText("yaml/quote-led-continuation.yaml"));
      expect(parsed).toEqual({ a: 'x "y"', b: "x 'y'", c: 'x, "y"];', d: 1 });
    })
  );
});
