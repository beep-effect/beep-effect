import { GlobPattern, GlobPatternError, GlobPatternOptions } from "@beep/glob";
import { assert, describe, it } from "@effect/vitest";
import { assertFailure, assertNone, assertSome, assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as Str from "effect/String";
import { minimatch as oracle } from "minimatch";
import { deliberatelyInvalid } from "./deliberatelyInvalid.ts";
import { legacySamples } from "./legacyOracle.ts";

describe("GlobPattern.compile", () => {
  it.effect("each question mark consumes one Unicode code point", () =>
    Effect.gen(function* () {
      const single = yield* GlobPattern.compile("?");
      const pair = yield* GlobPattern.compile("??");
      const mixed = yield* GlobPattern.compile("file-?[-].txt");
      assert.isTrue(single.matches("𐀍"));
      assert.isFalse(pair.matches("𐀍"));
      assert.isTrue(pair.matches("𐀍a"));
      assert.isTrue(mixed.matches("file-𐀍-.txt"));
    })
  );

  it.effect("compiles and matches with segment-scoped star", () =>
    Effect.gen(function* () {
      const p = yield* GlobPattern.compile("packages/*");
      assert.strictEqual(p.source, "packages/*");
      assert.isTrue(p.matches("packages/a"));
      assert.isFalse(p.matches("packages/a/b"));
      assert.isFalse(p.matches("other/a"));
    })
  );

  it.effect("globstar is real: packages/** matches nested paths", () =>
    Effect.gen(function* () {
      const p = yield* GlobPattern.compile("packages/**");
      assert.isTrue(p.matches("packages/a"));
      assert.isTrue(p.matches("packages/a/b"));
    })
  );

  it.effect("honours options: dot", () =>
    Effect.gen(function* () {
      const p = yield* GlobPattern.compile("*", GlobPatternOptions.make({ dot: true }));
      assert.isTrue(p.matches(".hidden"));
      const q = yield* GlobPattern.compile("*");
      assert.isFalse(q.matches(".hidden"));
    })
  );

  it.effect("honours options: nocase", () =>
    Effect.gen(function* () {
      const p = yield* GlobPattern.compile("AbC", GlobPatternOptions.make({ nocase: true }));
      assert.isTrue(p.matches("abc"));
    })
  );

  it.effect("honours options: platform win32 splits backslashes; posix default does not", () =>
    Effect.gen(function* () {
      const win = yield* GlobPattern.compile("a/b", GlobPatternOptions.make({ platform: "win32" }));
      assert.isTrue(win.matches("a\\b"));
      const posix = yield* GlobPattern.compile("a/b");
      assert.isFalse(posix.matches("a\\b"));
    })
  );

  it.effect("fails typed with PatternTooLong past 64KB", () =>
    Effect.gen(function* () {
      const e = yield* Effect.flip(GlobPattern.compile(Str.repeat(65_537)("a")));
      assert.instanceOf(e, GlobPatternError);
      assert.strictEqual(e._tag, "GlobPatternError");
      assert.strictEqual(e.reason, "PatternTooLong");
      assert.strictEqual(e.limit, 65_536);
      assert.strictEqual(e.actual, 65_537);
      assert.isBelow(e.message.length, 250, "the pattern is truncated in the message");
    })
  );

  it.effect("fails typed with ExpansionBudgetExceeded on a brace bomb", () =>
    Effect.gen(function* () {
      const e = yield* Effect.flip(GlobPattern.compile(Str.repeat(17)("{a,b}")));
      assert.strictEqual(e.reason, "ExpansionBudgetExceeded");
      assert.strictEqual(e.limit, 100_000);
    })
  );

  it.effect("fails typed with NestingDepthExceeded on deep comma nesting", () =>
    Effect.gen(function* () {
      const e = yield* Effect.flip(GlobPattern.compile(`${Str.repeat(300)("{")}a,b${Str.repeat(300)("}")}`));
      assert.strictEqual(e.reason, "NestingDepthExceeded");
      assert.strictEqual(e.limit, 256);
    })
  );

  it.effect("rejects a defaults-rejected pattern typed even under permissive options", () =>
    Effect.gen(function* () {
      const e = yield* Effect.flip(
        GlobPattern.compile(Str.repeat(17)("{a,b}"), GlobPatternOptions.make({ nobrace: true }))
      );
      assert.instanceOf(
        e,
        GlobPatternError,
        "nobrace masks the bomb only from the effective engine; a GlobPattern value must stay defaults-compilable, so the same typed error surfaces, never a defect"
      );
      assert.strictEqual(e.reason, "ExpansionBudgetExceeded");
    })
  );

  it.effect("honours a lowered braceExpandMax typed", () =>
    Effect.gen(function* () {
      const e = yield* Effect.flip(GlobPattern.compile("{a,b}{c,d}", GlobPatternOptions.make({ braceExpandMax: 3 })));
      assert.strictEqual(e.reason, "ExpansionBudgetExceeded");
      assert.strictEqual(e.limit, 3);
    })
  );
});

describe("GlobPattern metadata", () => {
  it.effect("hasMagic distinguishes wildcards from literals", () =>
    Effect.gen(function* () {
      assert.isTrue((yield* GlobPattern.compile("packages/*")).hasMagic);
      assert.isFalse((yield* GlobPattern.compile("packages/internal")).hasMagic);
      assert.isTrue((yield* GlobPattern.compile("a?b")).hasMagic);
      assert.isFalse((yield* GlobPattern.compile("{a,b}")).hasMagic);
      assert.isTrue((yield* GlobPattern.compile("{a,b}", GlobPatternOptions.make({ magicalBraces: true }))).hasMagic);
    })
  );

  it.effect("negated reflects leading-bang whole-pattern negation", () =>
    Effect.gen(function* () {
      assert.isTrue((yield* GlobPattern.compile("!packages/*")).negated);
      assert.isFalse((yield* GlobPattern.compile("packages/*")).negated);
      const n = yield* GlobPattern.compile("!packages/*");
      assert.isFalse(n.matches("packages/a"));
      assert.isTrue(n.matches("other/a"));
    })
  );

  it.effect("enumerationPrefix is the leading literal directory run", () =>
    Effect.gen(function* () {
      assert.strictEqual((yield* GlobPattern.compile("packages/*")).enumerationPrefix, "packages/");
      assert.strictEqual((yield* GlobPattern.compile("pkg-*")).enumerationPrefix, "");
      assert.strictEqual((yield* GlobPattern.compile("a/b/*")).enumerationPrefix, "a/b/");
      assert.strictEqual((yield* GlobPattern.compile("*/x")).enumerationPrefix, "");
      assert.strictEqual((yield* GlobPattern.compile("packages/**")).enumerationPrefix, "packages/");
    })
  );

  it.effect("enumerationPrefix on an all-literal pattern is every segment", () =>
    Effect.gen(function* () {
      assert.strictEqual((yield* GlobPattern.compile("a/b/c")).enumerationPrefix, "a/b/c/");
    })
  );

  it.effect("enumerationPrefix strips negation and takes the common run across brace alternatives", () =>
    Effect.gen(function* () {
      assert.strictEqual((yield* GlobPattern.compile("!packages/*")).enumerationPrefix, "packages/");
      assert.strictEqual((yield* GlobPattern.compile("a/{b,c}/*")).enumerationPrefix, "a/");
      assert.strictEqual((yield* GlobPattern.compile("{a/x,a/y}/*")).enumerationPrefix, "a/");
    })
  );

  it.effect("crossesSegments is true iff matching can go deeper than the prefix by more than one level", () =>
    Effect.gen(function* () {
      assert.isTrue((yield* GlobPattern.compile("packages/**")).crossesSegments);
      assert.isFalse((yield* GlobPattern.compile("packages/*")).crossesSegments);
      assert.isTrue((yield* GlobPattern.compile("*/x")).crossesSegments);
      assert.isFalse((yield* GlobPattern.compile("*.js")).crossesSegments);
      assert.isTrue((yield* GlobPattern.compile("packages/*/x")).crossesSegments);
      assert.isFalse(
        (yield* GlobPattern.compile("a/**", GlobPatternOptions.make({ noglobstar: true }))).crossesSegments
      );
    })
  );

  it.effect("mayMatchBelow admits a directory iff some path below it could still match", () =>
    Effect.gen(function* () {
      const scoped = yield* GlobPattern.compile("packages/*/test/**/*.ts");
      assert.isTrue(scoped.mayMatchBelow("packages"));
      assert.isTrue(scoped.mayMatchBelow("packages/glob"));
      assert.isTrue(scoped.mayMatchBelow("packages/glob/test/internal"));
      assert.isFalse(scoped.mayMatchBelow("packages/glob/src"));
      assert.isFalse(scoped.mayMatchBelow("apps"));

      const braced = yield* GlobPattern.compile("{src,dist}/*.ts");
      assert.isTrue(braced.mayMatchBelow("src"));
      assert.isTrue(braced.mayMatchBelow("dist"));
      assert.isFalse(braced.mayMatchBelow("docs"));
      assert.isFalse(braced.mayMatchBelow("src/nested"));
    })
  );

  it.effect("literalPath names the one path a pattern can match, resolving escapes", () =>
    Effect.gen(function* () {
      assertSome((yield* GlobPattern.compile("src/index.ts")).literalPath, "src/index.ts");
      assertSome((yield* GlobPattern.compile(GlobPattern.escape("src/a*b.ts"))).literalPath, "src/a*b.ts");
      assertNone((yield* GlobPattern.compile("src/{a,b}.ts")).literalPath);
      assertNone((yield* GlobPattern.compile("src/*.ts")).literalPath);
      assertNone((yield* GlobPattern.compile("!src/index.ts")).literalPath);
      assertNone((yield* GlobPattern.compile("index.ts", GlobPatternOptions.make({ matchBase: true }))).literalPath);
    })
  );

  it.effect("mayMatchBelow honors dot, negation and matchBase", () =>
    Effect.gen(function* () {
      assert.isFalse((yield* GlobPattern.compile("**/*.ts")).mayMatchBelow(".git"));
      assert.isTrue(
        (yield* GlobPattern.compile("**/*.ts", GlobPatternOptions.make({ dot: true }))).mayMatchBelow(".git")
      );
      assert.isTrue((yield* GlobPattern.compile("!src/**")).mayMatchBelow("anything/else"));
      assert.isTrue(
        (yield* GlobPattern.compile("*.ts", GlobPatternOptions.make({ matchBase: true }))).mayMatchBelow("a/b/c")
      );
    })
  );
});

describe("GlobPattern construction and schema", () => {
  it("make succeeds on a compilable pattern and matches lazily", () => {
    const p = GlobPattern.make({ source: "*test*" });
    assert.isTrue(p.matches("vitest"));
    assert.isFalse(p.matches("vite"));
  });

  it("make throws on an uncompilable pattern (wiring defect at construction)", () => {
    assert.throws(() => GlobPattern.make({ source: Str.repeat(17)("{a,b}") }));
    assert.throws(() => GlobPattern.make({ source: Str.repeat(65_537)("a") }));
  });

  it.effect("class decode produces a working instance and encode emits only source", () =>
    Effect.gen(function* () {
      const p = yield* S.decodeEffect(GlobPattern)({ source: "@scope/*" });
      assert.instanceOf(p, GlobPattern);
      assert.isFalse(p.matches("somepkg"));
      assert.isTrue(p.matches("@scope/x"));
      const encoded = yield* S.encodeEffect(GlobPattern)(p);
      assert.deepStrictEqual(encoded, { source: "@scope/*" });
    })
  );

  it.effect("class decode rejects an uncompilable pattern as SchemaError", () =>
    Effect.gen(function* () {
      const e = yield* Effect.flip(S.decodeEffect(GlobPattern)({ source: Str.repeat(17)("{a,b}") }));
      assert.strictEqual(e._tag, "SchemaError");
      const guardMessages = SchemaIssue.makeFormatterStandardSchemaV1({
        checkHook: (filter) =>
          filter.issue._tag === "InvalidValue" ? String(filter.issue.annotations?.message) : undefined,
      })(e.issue).issues;
      assert.include(
        String(A.map(guardMessages, (issue) => issue.message)),
        "ExpansionBudgetExceeded",
        "the guard returns its message so the issue names the exceeded cap; a bare false would keep only the generic filter message"
      );
    })
  );

  it.effect("FromString decodes a bare string into a working instance and encodes back to source", () =>
    Effect.gen(function* () {
      const p = yield* S.decodeEffect(GlobPattern.FromString)("@scope/*");
      assert.instanceOf(p, GlobPattern);
      assert.isFalse(p.matches("somepkg"));
      const value1 = yield* S.encodeEffect(GlobPattern.FromString)(p);
      assert.strictEqual(value1, "@scope/*");
    })
  );

  it.effect("FromString surfaces uncompilable input as SchemaError", () =>
    Effect.gen(function* () {
      const e = yield* Effect.flip(S.decodeEffect(GlobPattern.FromString)(Str.repeat(17)("{a,b}")));
      assert.strictEqual(e._tag, "SchemaError");
    })
  );
});

describe("GlobPatternOptions", () => {
  it("rejects an explicit undefined for an optionalKey field", () => {
    assert.throws(() => GlobPatternOptions.make({ dot: deliberatelyInvalid<boolean>(undefined) }));
  });

  it("rejects an unknown platform", () => {
    assert.throws(() => GlobPatternOptions.make({ platform: deliberatelyInvalid<"posix">("vms") }));
  });

  it("rejects out-of-range or non-integer caps as wiring defects", () => {
    assert.throws(() => GlobPatternOptions.make({ braceExpandMax: 0 }));
    assert.throws(() => GlobPatternOptions.make({ braceExpandMax: 1.5 }));
    assert.throws(() => GlobPatternOptions.make({ braceExpandMax: Number.NaN }));
    assert.throws(() => GlobPatternOptions.make({ braceExpandMax: 100_001 }));
    assert.throws(() => GlobPatternOptions.make({ maxGlobstarRecursion: 0 }));
    assert.throws(() => GlobPatternOptions.make({ maxExtglobRecursion: 0 }));
    assert.throws(() => GlobPatternOptions.make({ optimizationLevel: 3 }));
    assert.throws(() => GlobPatternOptions.make({ optimizationLevel: -1 }));
  });

  it("accepts the full valid surface", () => {
    const o = GlobPatternOptions.make({
      nobrace: true,
      nocomment: true,
      nonegate: true,
      noglobstar: true,
      noext: true,
      dot: true,
      nocase: true,
      nocaseMagicOnly: true,
      magicalBraces: true,
      matchBase: true,
      flipNegate: true,
      partial: true,
      preserveMultipleSlashes: true,
      windowsPathsNoEscape: true,
      windowsNoMagicRoot: true,
      optimizationLevel: 2,
      platform: "win32",
      braceExpandMax: 100_000,
      maxGlobstarRecursion: 200,
      maxExtglobRecursion: 2,
    });
    assert.strictEqual(o.platform, "win32");
    assert.strictEqual(o.braceExpandMax, 100_000);
  });
});

describe("GlobPattern statics", () => {
  it.effect("escape produces a pattern matching exactly the literal", () =>
    Effect.gen(function* () {
      const p = yield* GlobPattern.compile(GlobPattern.escape("has*star"));
      assert.isTrue(p.matches("has*star"));
      assert.isFalse(p.matches("hasXstar"));
    })
  );

  it("unescape round-trips escape", () => {
    for (const s of ["a*b?", "[x](y)", "plain"]) {
      assert.strictEqual(GlobPattern.unescape(GlobPattern.escape(s)), s);
    }
  });

  it("escape honours windowsPathsNoEscape bracket style", () => {
    assert.strictEqual(GlobPattern.escape("a*b", GlobPatternOptions.make({ windowsPathsNoEscape: true })), "a[*]b");
  });
});

describe("GlobPattern oracle (public seam)", () => {
  it.effect.prop(
    "agrees with independently recorded upstream cases through compile and matches",
    [legacySamples("public-facade")],
    ([[, pattern, candidate, options, expected]]) =>
      Effect.gen(function* () {
        const compiled = yield* GlobPattern.compile(pattern, GlobPatternOptions.make(options));
        assert.strictEqual(compiled.matches(candidate), expected, `${pattern} vs ${candidate}`);
      }),
    { arbitrary: { runs: 200 } }
  );
});

describe("GlobPattern.compileResult", () => {
  it.effect("terminates large singletons and non-advancing ranges in both compile forms", () =>
    Effect.gen(function* () {
      for (const source of [
        "{9007199254740992..9007199254740992}",
        "{9007199254740991..9007199254740992}",
        "{9007199254740992..9007199254740994}",
      ]) {
        const sync = GlobPattern.compileResult(source);
        const compiled = yield* GlobPattern.compile(source);
        assertSuccess(sync, Result.getOrThrow(sync));
        assert.isTrue(sync.success.matches("9007199254740992"));
        assert.isTrue(compiled.matches("9007199254740992"));
        assert.isFalse(sync.success.matches("other"));
        assert.isFalse(compiled.matches("other"));
      }
    })
  );

  it.effect("returns typed failures for non-finite member arithmetic in both compile forms", () =>
    Effect.gen(function* () {
      const huge = Str.repeat(310)("9");
      const finite = `1${Str.repeat(308)("0")}`;
      for (const source of [
        `{${huge}..${huge}}`,
        `{1..${huge}..${huge}}`,
        `{-${finite}..${finite}}`,
        `{-${finite}..${finite}..${huge}}`,
      ]) {
        const sync = GlobPattern.compileResult(source);
        const error = yield* Effect.flip(GlobPattern.compile(source));
        assertFailure(sync, error);
        assert.instanceOf(error, GlobPatternError);
        assert.strictEqual(error._tag, "GlobPatternError");
        assert.strictEqual(error.pattern, source);
        assert.strictEqual(error.reason, "ExpansionBudgetExceeded");
        assert.strictEqual(error.limit, 100_000);
        assert.strictEqual(error.actual, Number.POSITIVE_INFINITY);
      }
    })
  );

  it("preserves an overflowing expansion count in a synchronous typed failure", () => {
    const source = `{1..${Str.repeat(310)("9")}}`;
    const result = GlobPattern.compileResult(source);
    assertFailure(result, result.pipe(Result.flip, Result.getOrThrow));
    assert.instanceOf(result.failure, GlobPatternError);
    assert.strictEqual(result.failure.pattern, source);
    assert.strictEqual(result.failure.reason, "ExpansionBudgetExceeded");
    assert.strictEqual(result.failure.limit, 100_000);
    assert.strictEqual(result.failure.actual, Number.POSITIVE_INFINITY);
  });

  it.effect("preserves an overflowing expansion count in the Effect failure channel", () =>
    Effect.gen(function* () {
      const source = `{1..${Str.repeat(310)("9")}}`;
      const error = yield* Effect.flip(GlobPattern.compile(source));
      assert.instanceOf(error, GlobPatternError);
      assert.strictEqual(error._tag, "GlobPatternError");
      assert.strictEqual(error.pattern, source);
      assert.strictEqual(error.reason, "ExpansionBudgetExceeded");
      assert.strictEqual(error.limit, 100_000);
      assert.strictEqual(error.actual, Number.POSITIVE_INFINITY);
    })
  );

  it("compiles synchronously without an Effect runtime", () => {
    const r = GlobPattern.compileResult("packages/*");
    assertSuccess(r, Result.getOrThrow(r));
    assert.strictEqual(r.success.source, "packages/*");
    assert.isTrue(r.success.matches("packages/a"));
    assert.isFalse(r.success.matches("packages/a/b"));
  });

  it("is total: a guard trip is a Result failure, never a throw", () => {
    const r = GlobPattern.compileResult(Str.repeat(65_537)("a"));
    assertFailure(r, r.pipe(Result.flip, Result.getOrThrow));
    assert.instanceOf(r.failure, GlobPatternError);
    assert.strictEqual(r.failure.reason, "PatternTooLong");
  });

  it.effect("carries the same typed error as compile for every guard", () =>
    Effect.gen(function* () {
      for (const source of [
        Str.repeat(65_537)("a"),
        Str.repeat(17)("{a,b}"),
        `${Str.repeat(300)("{")}a,b${Str.repeat(300)("}")}`,
      ]) {
        const sync = GlobPattern.compileResult(source);
        const eff = yield* Effect.flip(GlobPattern.compile(source));
        assertFailure(sync, sync.pipe(Result.flip, Result.getOrThrow));
        assertFailure(sync, eff);
        assert.strictEqual(sync.failure.reason, eff.reason);
        assert.strictEqual(sync.failure.limit, eff.limit);
        assert.strictEqual(sync.failure.actual, eff.actual);
      }
    })
  );

  it.effect(
    "honours options identically to compile: the dot divergence one consumer hit compiling one pattern shape with dot: true and with defaults, so the sync form never makes semantics drift",
    () =>
      Effect.gen(function* () {
        const withDot = GlobPattern.compileResult("*", GlobPatternOptions.make({ dot: true }));
        const withDefaults = GlobPattern.compileResult("*");
        assertSuccess(withDot, Result.getOrThrow(withDot));
        assertSuccess(withDefaults, Result.getOrThrow(withDefaults));
        assert.isTrue(withDot.success.matches(".hidden"));
        assert.isFalse(withDefaults.success.matches(".hidden"));

        const effDot = yield* GlobPattern.compile("*", GlobPatternOptions.make({ dot: true }));
        const effDefaults = yield* GlobPattern.compile("*");
        assert.strictEqual(withDot.success.matches(".hidden"), effDot.matches(".hidden"));
        assert.strictEqual(withDefaults.success.matches(".hidden"), effDefaults.matches(".hidden"));
      })
  );

  it.effect("agrees with compile on the enumerator getters", () =>
    Effect.gen(function* () {
      const sync = GlobPattern.compileResult("packages/**/*.ts");
      const eff = yield* GlobPattern.compile("packages/**/*.ts");
      assertSuccess(sync, Result.getOrThrow(sync));
      assert.strictEqual(sync.success.enumerationPrefix, eff.enumerationPrefix);
      assert.strictEqual(sync.success.crossesSegments, eff.crossesSegments);
      assert.strictEqual(sync.success.hasMagic, eff.hasMagic);
      assert.strictEqual(sync.success.negated, eff.negated);
    })
  );

  it("still rejects a defaults-uncompilable pattern under permissive options", () => {
    const r = GlobPattern.compileResult(Str.repeat(17)("{a,b}"), GlobPatternOptions.make({ nobrace: true }));
    assertFailure(r, r.pipe(Result.flip, Result.getOrThrow));
  });
});

describe("GlobPattern round-3 regressions", () => {
  it.effect("matches the rounded range endpoint and preserves max-five failures in both APIs", () =>
    Effect.gen(function* () {
      const source = "{18014398509481984..18014398509482004..5}";
      const sync = GlobPattern.compileResult(source);
      assertSuccess(sync, Result.getOrThrow(sync));
      const compiled = yield* GlobPattern.compile(source);
      assert.isTrue(sync.success.matches("18014398509482004"));
      assert.isTrue(compiled.matches("18014398509482004"));
      const options = GlobPatternOptions.make({ braceExpandMax: 5 });
      const failed = GlobPattern.compileResult(source, options);
      const error = yield* Effect.flip(GlobPattern.compile(source, options));
      assertFailure(failed, error);
      assert.instanceOf(error, GlobPatternError);
      assert.strictEqual(error.reason, "ExpansionBudgetExceeded");
      assert.strictEqual(error.limit, 5);
      assert.strictEqual(error.actual, 6);
    })
  );

  it.effect("matches overlapping repetition through both public compilation APIs", () =>
    Effect.gen(function* () {
      for (const options of [{}, { nocase: true }, { dot: true }]) {
        const pattern = "*(a|aa)b";
        const sync = GlobPattern.compileResult(pattern, GlobPatternOptions.make(options));
        assertSuccess(sync, Result.getOrThrow(sync));
        const compiled = yield* GlobPattern.compile(pattern, GlobPatternOptions.make(options));
        for (const candidate of ["b", "aaaab", "aaaaac", "Ab", ".ab", "a/b"]) {
          assert.strictEqual(sync.success.matches(candidate), oracle(candidate, pattern, options));
          assert.strictEqual(compiled.matches(candidate), oracle(candidate, pattern, options));
        }
      }
    })
  );
});
