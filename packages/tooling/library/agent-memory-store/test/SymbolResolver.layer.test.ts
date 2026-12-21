/**
 * Public synthetic SCIP fixtures labelled only by agent-memory-store-p3.
 * @packageDocumentation
 */
import {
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
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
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
      for (const symbolRoles of [null, -1, 0.5, "1"]) {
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
