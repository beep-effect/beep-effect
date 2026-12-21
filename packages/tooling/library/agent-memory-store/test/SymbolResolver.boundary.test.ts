/**
 * Inert synthetic source fixtures labelled only by agent-memory-store-p3.
 * @packageDocumentation
 */
import {
  makeScipSymbolResolverLayer,
  normalizedSymbolSpanHash,
  ScipSymbol,
  SymbolReference,
  SymbolResolver,
} from "@beep/agent-memory-store";
import { PosixPath } from "@beep/schema";
import * as NodePath from "@effect/platform-node/NodePath";
import { expect, it } from "@effect/vitest";
import { assertFailure, assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { TestPlatform } from "./projector-support.ts";

const symbol = ScipSymbol.make("scip-typescript npm public-fixture 0.0.0 goal.");
const indexPath = PosixPath.make("inert-index.json");
const encodeFixture = S.encodeEffect(S.fromJsonString(S.Unknown));
const goalBytes = new TextEncoder().encode("goal\n");

const resolveInert = Effect.fnUntraced(function* (
  relativePath: unknown,
  root: PosixPath,
  source: FileSystem.FileSystem["stream"],
  range: ReadonlyArray<number> = [0, 0, 4],
  pathLayer: Layer.Layer<Path.Path> = NodePath.layerPosix
) {
  const index = yield* encodeFixture({
    documents: [{ relativePath, occurrences: [{ symbol, range, symbolRoles: 1 }] }],
  });
  const attempts: Array<string> = [];
  const noop = FileSystem.makeNoop({});
  const record = Effect.fn("InertScip.record")((method: string, path: string) =>
    Effect.sync(() => {
      attempts.push(`${method}:${path}`);
    })
  );
  const fs = FileSystem.makeNoop({
    readFileString: Effect.fn("InertScip.readFileString")((path: string) =>
      path === indexPath ? Effect.succeed(index) : record("readFileString", path).pipe(Effect.as(""))
    ),
    readFile: Effect.fn("InertScip.readFile")((path: string) =>
      record("readFile", path).pipe(Effect.as(new Uint8Array()))
    ),
    open: Effect.fn("InertScip.open")((path: string) => record("open", path).pipe(Effect.andThen(noop.open(path)))),
    stream: (path, options) => {
      attempts.push(`stream:${path}`);
      return source(path, options);
    },
  });
  const spanHash = yield* normalizedSymbolSpanHash("goal");
  const result = yield* Layer.build(
    makeScipSymbolResolverLayer(root, indexPath).pipe(
      Layer.provide(Layer.succeed(FileSystem.FileSystem, fs)),
      Layer.provide(pathLayer)
    )
  ).pipe(
    Effect.flatMap((context) =>
      Context.get(context, SymbolResolver).resolve(SymbolReference.make({ symbol, spanHash }))
    ),
    Effect.result
  );
  return { result, attempts };
});

it.layer(TestPlatform, { timeout: "30 seconds" })("inert SCIP source boundaries", (it) => {
  it.effect("rejects noncanonical or malformed indexed paths before any source read", () =>
    Effect.gen(function* () {
      const malformed: ReadonlyArray<unknown> = [
        "",
        "/goal.ts",
        "../goal.ts",
        "nested/../goal.ts",
        "nested\n/../goal.ts",
        "nested\r/../goal.ts",
        "nested\u2028/../goal.ts",
        "nested\u2029/../goal.ts",
        "nested/./goal.ts",
        "nested//goal.ts",
        "nested/",
        "nested\\goal.ts",
        "nested/goal\0.ts",
        "goal.ts\n",
        "\ud800.ts",
        null,
        7,
        {},
        [],
      ];
      yield* Effect.forEach(
        malformed,
        Effect.fnUntraced(function* (relativePath: unknown) {
          const { result, attempts } = yield* resolveInert(relativePath, PosixPath.make("/synthetic/source"), () =>
            Stream.succeed(goalBytes)
          );
          assertFailure(
            Result.mapError(result, (error) => error._tag),
            "SymbolResolutionError"
          );
          expect(attempts).toEqual([]);
        }),
        { concurrency: 1 }
      );
    })
  );

  it.effect("checks platform-normalized containment before opening an otherwise valid POSIX name", () =>
    Effect.gen(function* () {
      const { result, attempts } = yield* resolveInert(
        "C:goal.ts",
        PosixPath.make("C:/synthetic/source"),
        () => Stream.succeed(goalBytes),
        [0, 0, 4],
        NodePath.layerWin32
      );
      assertFailure(
        Result.mapError(result, (error) => error._tag),
        "SymbolResolutionError"
      );
      expect(attempts).toEqual([]);
    })
  );

  it.effect("keeps normalized relative roots, nested Unicode names and spaces inside the root", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const relativePath = "nested/公開 goal.ts";
      yield* Effect.forEach(
        [".", "synthetic/./source", "/synthetic/source"],
        Effect.fnUntraced(function* (root: string) {
          const { result, attempts } = yield* resolveInert(relativePath, PosixPath.make(root), () =>
            Stream.succeed(goalBytes)
          );
          assertSuccess(
            Result.map(result, (value) => value.liveness),
            "live"
          );
          expect(attempts).toEqual([`stream:${path.resolve(root, relativePath)}`]);
        }),
        { concurrency: 1 }
      );
    })
  );

  it.effect("counts the required prefix across short reads at, below and above the hard scan limit", () =>
    Effect.gen(function* () {
      const limit = 16 * 1024 * 1024;
      const filler = new Uint8Array(4096).fill(120);
      const first = new Uint8Array([120]);
      const beforeFinal = 1 + 4095 * filler.length;
      yield* Effect.forEach(
        [limit - 1, limit, limit + 1],
        Effect.fnUntraced(function* (prefixLength: number) {
          const final = new Uint8Array(4096).fill(120);
          const linefeed = prefixLength - beforeFinal - 1;
          final.set(goalBytes, linefeed - 4);
          final.fill(255, linefeed + 1);
          let closed = 0;
          const { result, attempts } = yield* resolveInert(
            "goal.ts",
            PosixPath.make("/synthetic/source"),
            (_path, options) => {
              expect(options).toEqual({ chunkSize: 4096, bytesToRead: limit + 1 });
              return Stream.fromIterable([first, ...A.replicate(filler, 4095), final]).pipe(
                Stream.rechunk(1),
                Stream.ensuring(
                  Effect.sync(() => {
                    closed += 1;
                  })
                )
              );
            },
            [0, prefixLength - 5, prefixLength - 1]
          );
          if (prefixLength > limit) {
            assertFailure(
              Result.mapError(result, (error) => error._tag),
              "SymbolResolutionError"
            );
          } else {
            assertSuccess(
              Result.map(result, (value) => value.liveness),
              "live"
            );
          }
          expect(attempts).toEqual(["stream:/synthetic/source/goal.ts"]);
          expect(closed).toBe(1);
        }),
        { concurrency: 1 }
      );
    })
  );
});
