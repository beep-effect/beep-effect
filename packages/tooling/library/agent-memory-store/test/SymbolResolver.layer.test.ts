/**
 * Public synthetic SCIP fixtures labelled only by agent-memory-store-p3.
 * @packageDocumentation
 */
import {
  GlobalScipSymbol,
  makeScipSymbolResolverLayer,
  normalizedSymbolSpanHash,
  ScipIndex,
  ScipSymbol,
  SymbolReference,
  SymbolResolver,
} from "@beep/agent-memory-store";
import { PosixPath } from "@beep/schema";
import { expect, it } from "@effect/vitest";
import { assertFailure, assertSuccess } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { TestPlatform, tempDirectory } from "./projector-support.ts";

const symbol = ScipSymbol.make("scip-typescript npm public-fixture 0.0.0 src/`goal.ts`/goal.");
const encodeIndex = S.encodeEffect(S.fromJsonString(ScipIndex));
const encodeFixture = S.encodeEffect(S.fromJsonString(S.Unknown));
const decodeIndex = S.decodeUnknownResult(ScipIndex);

it.layer(TestPlatform, { timeout: "30 seconds" })("SCIP fixtures", (it) => {
  it.effect("defaults an omitted protobuf role to a reference and rejects invalid roles", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-default-role-");
      const indexPath = PosixPath.make(`${directory}/index.json`);
      const fixture = (roles: { readonly symbolRoles?: unknown }) => ({
        documents: [
          {
            relativePath: "goal.ts",
            occurrences: [
              { symbol, range: [0, 6, 10], symbolRoles: 1 },
              { symbol, range: [1, 9, 13], ...roles },
            ],
          },
        ],
      });
      expect(decodeIndex(fixture({}))).toEqual(decodeIndex(fixture({ symbolRoles: 0 })));
      for (const symbolRoles of [null, -1, 0.5, "1", 2147483648, 4294967297]) {
        assertFailure(
          Result.mapError(decodeIndex(fixture({ symbolRoles })), (error) => error._tag),
          "SchemaError"
        );
      }
      yield* fs.writeFileString(`${directory}/goal.ts`, "const goal = 1\nexport { goal }\n");
      const encoded42 = yield* encodeFixture(fixture({}));
      yield* fs.writeFileString(indexPath, encoded42);
      const context = yield* Layer.build(makeScipSymbolResolverLayer(indexPath)(PosixPath.make(directory)));
      const actual41 = yield* normalizedSymbolSpanHash("goal");
      const reference = SymbolReference.make({ symbol, spanHash: actual41 });
      const resolved = yield* Context.get(context, SymbolResolver).resolve(reference);
      expect(resolved.liveness).toBe("live");
      if (resolved.liveness === "live") {
        expect(resolved.definition.range.startLine).toBe(0);
      }
    })
  );

  it.effect("accepts escaped global fields, highlighting defaults and combined int32 roles", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-wire-");
      const indexPath = PosixPath.make(`${directory}/index.json`);
      yield* fs.writeFileString(`${directory}/goal.ts`, "goal");
      const spanHash = yield* normalizedSymbolSpanHash("goal");
      for (const symbolText of [
        "scip-example npm my  package 1.0.0 goal.",
        "scip  example n  pm . version  one goal.",
      ]) {
        const escaped = ScipSymbol.make(symbolText);
        expect(S.is(GlobalScipSymbol)(escaped)).toBe(true);
        for (const symbolRoles of [3, 9, 2147483647]) {
          const fixture = {
            documents: [
              {
                relativePath: "goal.ts",
                occurrences: [
                  { symbol: escaped, range: [0, 0, 4], symbolRoles },
                  { symbol: "", range: [0, 0, 1], symbolRoles: 1, syntaxKind: 4 },
                  { range: [0, 0, 1], syntaxKind: 4 },
                ],
              },
            ],
          };
          const encoded = yield* encodeFixture(fixture);
          yield* fs.writeFileString(indexPath, encoded);
          const context = yield* Layer.build(makeScipSymbolResolverLayer(PosixPath.make(directory), indexPath));
          const result = yield* Context.get(context, SymbolResolver).resolve(
            SymbolReference.make({ symbol: escaped, spanHash })
          );
          expect(result.liveness).toBe("live");
        }
      }
      for (const bare of [
        "goal",
        "local 1",
        "local-prefix npm package 1 goal.",
        "scip npm package 1  goal.",
        "scip npm package 1    goal.",
      ]) {
        expect(S.is(GlobalScipSymbol)(bare)).toBe(false);
      }
      expect(S.is(ScipSymbol)("")).toBe(false);
      expect(S.is(SymbolReference)({ symbol: "", spanHash })).toBe(false);
      for (const positionEncoding of [1, 3, 4, "UTF8"]) {
        assertFailure(
          Result.mapError(
            decodeIndex({ documents: [{ relativePath: "goal.ts", occurrences: [], positionEncoding }] }),
            (error) => error._tag
          ),
          "SchemaError"
        );
      }
      for (const positionEncoding of [0, 2, "UnspecifiedPositionEncoding", "UTF16CodeUnitOffsetFromLineStart"]) {
        expect(S.is(ScipIndex)({ documents: [{ relativePath: "goal.ts", occurrences: [], positionEncoding }] })).toBe(
          true
        );
      }
    })
  );

  it.effect("streams a bounded prefix, releases its handle and never loads a source document wholesale", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-bounded-");
      const sourcePath = `${directory}/goal.ts`;
      const indexPath = PosixPath.make(`${directory}/index.json`);
      const text = `goal\n${Str.repeat(2 * 1024 * 1024)("x")}`;
      yield* fs.writeFileString(sourcePath, text);
      const encoded = yield* encodeFixture({
        documents: [{ relativePath: "goal.ts", occurrences: [{ symbol, range: [0, 0, 4], symbolRoles: 1 }] }],
      });
      yield* fs.writeFileString(indexPath, encoded);
      let bytesRead = 0;
      let closed = 0;
      const wholeReads: Array<string> = [];
      const boundedFs = FileSystem.FileSystem.of({
        ...fs,
        readFileString: Effect.fn("ScipSourceSpy.readFileString")((path: string, encoding?: string) => {
          wholeReads.push(path);
          return fs.readFileString(path, encoding);
        }),
        stream: (path, options) =>
          fs.stream(path, options).pipe(
            Stream.map((bytes) => {
              bytesRead += bytes.length;
              return bytes;
            }),
            Stream.ensuring(
              Effect.sync(() => {
                closed += 1;
              })
            )
          ),
      });
      const context = yield* Layer.build(
        makeScipSymbolResolverLayer(PosixPath.make(directory), indexPath).pipe(
          Layer.provide(Layer.succeed(FileSystem.FileSystem, boundedFs))
        )
      );
      const spanHash = yield* normalizedSymbolSpanHash("goal");
      const resolved = yield* Context.get(context, SymbolResolver).resolve(SymbolReference.make({ symbol, spanHash }));
      expect(resolved.liveness).toBe("live");
      expect(wholeReads).toEqual([indexPath]);
      expect(bytesRead).toBeGreaterThan(0);
      expect(bytesRead).toBeLessThanOrEqual(4096);
      expect(bytesRead).toBeLessThan(text.length);
      expect(closed).toBe(1);
    })
  );

  it.effect("handles UTF-8 chunk splits, CRLF, BOMs, EOF lines and invalid source encodings", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-encoding-");
      const indexPath = PosixPath.make(`${directory}/index.json`);
      const check = Effect.fnUntraced(function* (
        source: string | Uint8Array,
        range: ReadonlyArray<number>,
        expected: string
      ) {
        yield* fs.writeFile(`${directory}/goal.ts`, P.isString(source) ? new TextEncoder().encode(source) : source);
        const encoded = yield* encodeFixture({
          documents: [
            { relativePath: "goal.ts", positionEncoding: 2, occurrences: [{ symbol, range, symbolRoles: 1 }] },
          ],
        });
        yield* fs.writeFileString(indexPath, encoded);
        const context = yield* Layer.build(makeScipSymbolResolverLayer(PosixPath.make(directory), indexPath));
        const spanHash = yield* normalizedSymbolSpanHash(expected);
        return yield* Context.get(context, SymbolResolver)
          .resolve(SymbolReference.make({ symbol, spanHash }))
          .pipe(Effect.result);
      });
      const cases: ReadonlyArray<readonly [string, ReadonlyArray<number>, string]> = [
        [`${Str.repeat(4095)("x")}🚀goal\r\nsecond\r\n`, [0, 4095, 1, 6], "🚀goal\nsecond"],
        [`${Str.repeat(4095)("x")}\r\ngoal\n`, [1, 0, 4], "goal"],
        [`${Str.repeat(128 * 1024)("x")}goal`, [0, 128 * 1024, 128 * 1024 + 4], "goal"],
        ["\ufeffgoal", [0, 1, 5], "goal"],
        ["first\rgoal", [0, 6, 10], "goal"],
        ["goal\r", [0, 0, 5], "goal\r"],
        ["goal\n", [1, 0, 0], ""],
        ["", [0, 0, 0], ""],
      ];
      for (const [source, range, span] of cases) {
        const result = yield* check(source, range, span);
        assertSuccess(
          Result.map(result, (value) => value.liveness),
          "live"
        );
      }
      const bounded = yield* check(new Uint8Array([103, 111, 97, 108, 10, 255]), [0, 0, 4], "goal");
      assertSuccess(
        Result.map(bounded, (value) => value.liveness),
        "live"
      );
      for (const bytes of [new Uint8Array([255, 10]), new Uint8Array([226, 130])]) {
        const result = yield* check(bytes, [0, 0, 1], "");
        assertFailure(
          Result.mapError(result, (error) => error._tag),
          "SymbolResolutionError"
        );
      }
    })
  );

  it.effect("fails closed before decoding a source that exceeds the scan budget", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-scan-limit-");
      const indexPath = PosixPath.make(`${directory}/index.json`);
      const encoded = yield* encodeFixture({
        documents: [{ relativePath: "goal.ts", occurrences: [{ symbol, range: [0, 0, 1], symbolRoles: 1 }] }],
      });
      yield* fs.writeFileString(indexPath, encoded);
      let closed = 0;
      const boundedFs = FileSystem.FileSystem.of({
        ...fs,
        stream: (_path, options) => {
          expect(options).toEqual({ chunkSize: 4096, bytesToRead: 16 * 1024 * 1024 + 1 });
          return Stream.succeed(new Uint8Array(16 * 1024 * 1024 + 1)).pipe(
            Stream.ensuring(
              Effect.sync(() => {
                closed += 1;
              })
            )
          );
        },
      });
      const context = yield* Layer.build(
        makeScipSymbolResolverLayer(PosixPath.make(directory), indexPath).pipe(
          Layer.provide(Layer.succeed(FileSystem.FileSystem, boundedFs))
        )
      );
      const spanHash = yield* normalizedSymbolSpanHash("goal");
      const result = yield* Context.get(context, SymbolResolver)
        .resolve(SymbolReference.make({ symbol, spanHash }))
        .pipe(Effect.result);
      assertFailure(
        Result.mapError(result, (error) => error._tag),
        "SymbolResolutionError"
      );
      expect(closed).toBe(1);
    })
  );

  it.effect("SCIP follows exact symbols through re-exports; changed spans only reverify", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-");
      const root = PosixPath.make(directory);
      const indexPath = PosixPath.make(`${directory}/index.json`);
      const span = "const goal = 1";
      yield* fs.writeFileString(`${directory}/moved.ts`, `${span}\nexport { goal }\n`);
      const index = ScipIndex.make({
        documents: [
          { relativePath: "barrel.ts", occurrences: [{ symbol, range: [0, 0, 4], symbolRoles: 8 }] },
          { relativePath: "moved.ts", occurrences: [{ symbol, range: [0, 0, span.length], symbolRoles: 1 }] },
        ],
      });
      const encoded40 = yield* encodeIndex(index);
      yield* fs.writeFileString(indexPath, encoded40);
      const context = yield* Layer.build(makeScipSymbolResolverLayer(root, indexPath));
      const resolver = Context.get(context, SymbolResolver);
      const actual39 = yield* normalizedSymbolSpanHash(span);
      const reference = SymbolReference.make({ symbol, spanHash: actual39 });
      const live = yield* resolver.resolve(reference);
      expect(live.liveness).toBe("live");
      if (live.liveness === "live") {
        expect(live.definition.relativePath).toBe("moved.ts");
      }
      yield* fs.writeFileString(`${directory}/moved.ts`, "const goal = 2\nexport { goal }\n");
      const changed = yield* resolver.resolve(reference);
      expect(changed.liveness).toBe("reverify");
      if (changed.liveness === "reverify") {
        expect(changed.actualSpanHash).not.toBe(changed.expectedSpanHash);
      }
      const resolved38 = yield* resolver.resolve(
        SymbolReference.make({ ...reference, symbol: ScipSymbol.make("goal") })
      );
      expect(resolved38.liveness).toBe("unresolved");
    })
  );

  it.effect("SCIP multiline ranges, ambiguity and malformed input fail closed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-ranges-");
      const root = PosixPath.make(directory);
      const indexPath = PosixPath.make(`${directory}/index.json`);
      yield* fs.writeFileString(`${directory}/goal.ts`, "first\nsecond\n");
      const actual37 = yield* normalizedSymbolSpanHash("first\nsecond");
      const reference = SymbolReference.make({ symbol, spanHash: actual37 });
      const check = Effect.fnUntraced(function* (range: readonly [number, number, number, number], copies: number) {
        const documents = Array.from({ length: copies }, () => ({
          relativePath: "goal.ts",
          occurrences: [{ symbol, range, symbolRoles: 1 }],
        }));
        const encoded36 = yield* encodeIndex(ScipIndex.make({ documents }));
        yield* fs.writeFileString(indexPath, encoded36);
        const context = yield* Layer.build(makeScipSymbolResolverLayer(root, indexPath));
        return yield* Context.get(context, SymbolResolver).resolve(reference).pipe(Effect.result);
      });
      const actual35 = yield* check([0, 0, 1, 6], 1);
      assertSuccess(
        Result.map(actual35, (value) => value.liveness),
        "live"
      );
      const actual34 = yield* check([0, 0, 1, 6], 2);
      assertSuccess(
        Result.map(actual34, (value) => value.liveness),
        "unresolved"
      );
      const actual33 = yield* check([0, 0, 1, 6], 0);
      assertSuccess(
        Result.map(actual33, (value) => value.liveness),
        "unresolved"
      );
      const actual32 = yield* check([9, 0, 9, 0], 1);
      assertFailure(
        Result.mapError(actual32, (error) => error._tag),
        "SymbolResolutionError"
      );
      const actual31 = yield* check([1, 0, 0, 0], 1);
      assertFailure(
        Result.mapError(actual31, (error) => error._tag),
        "SymbolResolutionError"
      );
      const actual30 = yield* check([0, 5, 0, 1], 1);
      assertFailure(
        Result.mapError(actual30, (error) => error._tag),
        "SymbolResolutionError"
      );
      const actual29 = yield* check([0, 0, 9, 0], 1);
      assertFailure(
        Result.mapError(actual29, (error) => error._tag),
        "SymbolResolutionError"
      );
      const actual28 = yield* check([0, 9, 1, 6], 1);
      assertFailure(
        Result.mapError(actual28, (error) => error._tag),
        "SymbolResolutionError"
      );
      const actual27 = yield* check([0, 0, 1, 99], 1);
      assertFailure(
        Result.mapError(actual27, (error) => error._tag),
        "SymbolResolutionError"
      );
      yield* fs.writeFileString(indexPath, "invalid-json");
      const actual26 = yield* Layer.build(makeScipSymbolResolverLayer(root, indexPath)).pipe(Effect.result);
      assertFailure(
        Result.mapError(actual26, (error) => error._tag),
        "SymbolResolutionError"
      );
      expect(S.is(ScipIndex)({ documents: [{ relativePath: "../escape.ts", occurrences: [] }] })).toBe(false);
    })
  );
});

it.prop(
  "schema-derived SCIP JSON roundtrips preserve documents, occurrences and defaults",
  [Arbitrary.schema(ScipIndex)],
  ([index]) => {
    const codec = S.fromJsonString(ScipIndex);
    const encoded = S.encodeResult(codec)(index);
    const decoded = Result.flatMap(encoded, S.decodeUnknownResult(codec));
    assertSuccess(
      Result.map(decoded, (value) => S.toEquivalence(ScipIndex)(value, index)),
      true
    );
  },
  { arbitrary: { runs: 100 } }
);
