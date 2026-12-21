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
      yield* fs.writeFileString(indexPath, yield* encodeFixture(fixture({})));
      const context = yield* Layer.build(makeScipSymbolResolverLayer(PosixPath.make(directory), indexPath));
      const reference = SymbolReference.make({ symbol, spanHash: yield* normalizedSymbolSpanHash("goal") });
      const resolved = yield* Context.get(context, SymbolResolver).resolve(reference);
      expect(resolved.liveness).toBe("live");
      if (resolved.liveness === "live") expect(resolved.definition.range.startLine).toBe(0);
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
      yield* fs.writeFileString(indexPath, yield* encodeIndex(index));
      const context = yield* Layer.build(makeScipSymbolResolverLayer(root, indexPath));
      const resolver = Context.get(context, SymbolResolver);
      const reference = SymbolReference.make({ symbol, spanHash: yield* normalizedSymbolSpanHash(span) });
      const live = yield* resolver.resolve(reference);
      expect(live.liveness).toBe("live");
      if (live.liveness === "live") expect(live.definition.relativePath).toBe("moved.ts");
      yield* fs.writeFileString(`${directory}/moved.ts`, "const goal = 2\nexport { goal }\n");
      const changed = yield* resolver.resolve(reference);
      expect(changed.liveness).toBe("reverify");
      if (changed.liveness === "reverify") expect(changed.actualSpanHash).not.toBe(changed.expectedSpanHash);
      expect(
        (yield* resolver.resolve(SymbolReference.make({ ...reference, symbol: ScipSymbol.make("goal") }))).liveness
      ).toBe("unresolved");
    })
  );

  it.effect("SCIP multiline ranges, ambiguity and malformed input fail closed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* tempDirectory("beep-scip-ranges-");
      const root = PosixPath.make(directory);
      const indexPath = PosixPath.make(`${directory}/index.json`);
      yield* fs.writeFileString(`${directory}/goal.ts`, "first\nsecond\n");
      const reference = SymbolReference.make({ symbol, spanHash: yield* normalizedSymbolSpanHash("first\nsecond") });
      const check = Effect.fnUntraced(function* (range: readonly [number, number, number, number], copies: number) {
        const documents = Array.from({ length: copies }, () => ({
          relativePath: "goal.ts",
          occurrences: [{ symbol, range, symbolRoles: 1 }],
        }));
        yield* fs.writeFileString(indexPath, yield* encodeIndex(ScipIndex.make({ documents })));
        const context = yield* Layer.build(makeScipSymbolResolverLayer(root, indexPath));
        return yield* Context.get(context, SymbolResolver).resolve(reference).pipe(Effect.result);
      });
      assertSuccess(
        Result.map(yield* check([0, 0, 1, 6], 1), (value) => value.liveness),
        "live"
      );
      assertSuccess(
        Result.map(yield* check([0, 0, 1, 6], 2), (value) => value.liveness),
        "unresolved"
      );
      assertFailure(
        Result.mapError(yield* check([1, 0, 0, 0], 1), (error) => error._tag),
        "SymbolResolutionError"
      );
      assertFailure(
        Result.mapError(yield* check([0, 5, 0, 1], 1), (error) => error._tag),
        "SymbolResolutionError"
      );
      assertFailure(
        Result.mapError(yield* check([0, 0, 9, 0], 1), (error) => error._tag),
        "SymbolResolutionError"
      );
      assertFailure(
        Result.mapError(yield* check([0, 9, 1, 6], 1), (error) => error._tag),
        "SymbolResolutionError"
      );
      assertFailure(
        Result.mapError(yield* check([0, 0, 1, 99], 1), (error) => error._tag),
        "SymbolResolutionError"
      );
      yield* fs.writeFileString(indexPath, "invalid-json");
      assertFailure(
        Result.mapError(
          yield* Layer.build(makeScipSymbolResolverLayer(root, indexPath)).pipe(Effect.result),
          (error) => error._tag
        ),
        "SymbolResolutionError"
      );
      expect(S.is(ScipIndex)({ documents: [{ relativePath: "../escape.ts", occurrences: [] }] })).toBe(false);
    })
  );
});
