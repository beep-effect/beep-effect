import { parseCSTAll } from "@beep/yaml/internal/cst-parser";
import { lexAll } from "@beep/yaml/internal/lexer";
import { assert, describe, it } from "@effect/vitest";
import * as A from "effect/Array";
import { identity } from "effect/Function";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { loadAllTestCases } from "./support/suite.ts";
import type { YamlToken } from "@beep/yaml/internal/token";

const UnknownJson = S.fromJsonString(S.Unknown);

const allCases = loadAllTestCases();

type CorpusCase = (typeof allCases)[number];

function checkTokenTiling(tc: CorpusCase, token: YamlToken.Data, cursor: number): void {
  if (token.offset < cursor) {
    assert.fail(`[${tc.id}] ${token.kind}@${token.offset}: overlaps previous token ending at ${cursor}`);
  }
  if (token.offset > cursor && !/^[ \t\r]*$/.test(Str.slice(cursor, token.offset)(tc.yaml))) {
    assert.fail(
      `[${tc.id}] ${token.kind}@${token.offset}: non-whitespace gap ${Result.getOrThrowWith(S.encodeUnknownResult(UnknownJson)(Str.slice(cursor, token.offset)(tc.yaml)), identity)}`
    );
  }
}

function checkCaseTokens(tc: CorpusCase): number {
  const tokens = lexAll(tc.yaml);
  let cursor = 0;
  for (const token of tokens) {
    checkTokenTiling(tc, token, cursor);
    cursor = token.offset + token.length;
  }
  if (cursor < tc.yaml.length && !/^[ \t\r\n]*$/.test(Str.slice(cursor)(tc.yaml))) {
    assert.fail(`[${tc.id}] tokens cover ${cursor} of ${tc.yaml.length} source units`);
  }
  return tokens.length;
}

describe("token position fidelity (yaml-test-suite corpus)", () => {
  it("tokens cover every fixture: ordered, non-overlapping, whitespace-only gaps", () => {
    let tokensChecked = 0;
    for (const tc of allCases) {
      tokensChecked += checkCaseTokens(tc);
    }
    assert.isAbove(tokensChecked, 5_000, "corpus walk must actually check tokens");
  });
});

describe("EOF source fidelity regressions", () => {
  for (const source of ["hello  ", "a: hello \t", "- hello  ", "hello  # comment", "a: hello  \r\nb: world  "]) {
    it(`tiles token and CST spans through EOF for ${Result.getOrThrowWith(S.encodeUnknownResult(UnknownJson)(source), identity)}`, () => {
      const tokens = lexAll(source);
      let cursor = 0;
      for (const token of tokens) {
        assert.strictEqual(token.offset, cursor);
        cursor += token.length;
      }
      assert.strictEqual(cursor, source.length);
      assert.strictEqual(
        A.join(
          A.map(tokens, (token) => Str.slice(token.offset, token.offset + token.length)(source)),
          ""
        ),
        source
      );
      const documents = parseCSTAll(source);
      assert.strictEqual(
        A.join(
          A.map(documents, (document) => document.source),
          ""
        ),
        source
      );
      assert.strictEqual(documents[0]?.offset, 0);
      assert.strictEqual(documents[0]?.length, source.length);
    });
  }
});
