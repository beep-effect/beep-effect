import {
  WorkspacePatternReadError,
  WorkspacePatternReadFailureKind,
  WorkspacePatterns,
} from "@beep/repo-workspaces/WorkspacePatterns";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { assert, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Yaml from "effect/encoding/Yaml";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };
const json = S.fromJsonString(S.Json);
const jsonEntries = S.Array(S.Json).pipe(Arbitrary.schema);
const utf8SafeStringEntries = S.Array(S.String).pipe(
  Arbitrary.schema,
  Arbitrary.filter((entries) => A.every(entries, (entry) => entry.isWellFormed()))
);

it.effect.prop(
  "WorkspacePatternReadFailureKind decode(encode(x)) equals x and decoding never fails",
  [Arbitrary.schema(WorkspacePatternReadFailureKind)],
  ([value]) =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(WorkspacePatternReadFailureKind)(value);
      const decoded = yield* S.decodeEffect(WorkspacePatternReadFailureKind)(encoded);
      assert.isTrue(S.toEquivalence(WorkspacePatternReadFailureKind)(decoded, value));
      const value1 = yield* S.encodeEffect(WorkspacePatternReadFailureKind)(decoded);
      assert.deepStrictEqual(value1, encoded);
    }),
  runs
);

it.effect.prop(
  "WorkspacePatternReadError decode(encode(x)) equals x and never fails",
  [Arbitrary.schema(WorkspacePatternReadError)],
  ([value]) =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(WorkspacePatternReadError)(value);
      const decoded = yield* S.decodeEffect(WorkspacePatternReadError)(encoded);
      assert.isTrue(S.toEquivalence(WorkspacePatternReadError)(decoded, value));
      const encodedAgain = yield* S.encodeEffect(WorkspacePatternReadError)(decoded);
      assert.deepStrictEqual(encodedAgain, encoded);
    }),
  runs
);

it.effect.prop(
  "pattern extraction is idempotent and faithful through canonical document serialization",
  [jsonEntries],
  ([entries]) =>
    Effect.gen(function* () {
      const expected = A.filter(entries, P.isString);
      assertSome(WorkspacePatterns.stringsOf(entries), expected);
      assertSome(WorkspacePatterns.stringsOf(expected), expected);
      const pnpm = WorkspacePatterns.fromPnpmWorkspace({ packages: entries });
      const manifest = WorkspacePatterns.fromManifest({ workspaces: { packages: entries } });
      assert.deepStrictEqual(pnpm, expected);
      assert.deepStrictEqual(manifest, expected);
      const argument = S.decodeEffect(json);
      const value4 = yield* S.encodeEffect(json)({ packages: pnpm });
      const value2 = yield* argument(value4);
      assert.deepStrictEqual(WorkspacePatterns.fromPnpmWorkspace(value2), pnpm);
      const argument1 = S.decodeEffect(json);
      const value5 = yield* S.encodeEffect(json)({ workspaces: manifest });
      const value3 = yield* argument1(value5);
      assert.deepStrictEqual(WorkspacePatterns.fromManifest(value3), manifest);
      assert.deepStrictEqual(WorkspacePatterns.fromPnpmWorkspace({ packages: pnpm }), pnpm);
      assert.deepStrictEqual(WorkspacePatterns.fromManifest({ workspaces: manifest }), manifest);
    }),
  runs
);

it.layer(Path.layer, { timeout: "30 seconds" })("WorkspacePatterns.read fidelity", (it) => {
  it.effect.prop(
    "WorkspacePatterns.read preserves YAML patterns, gives them precedence, and falls back to JSON for an empty list",
    [utf8SafeStringEntries, utf8SafeStringEntries],
    ([patterns, fallback]) =>
      Effect.gen(function* () {
        const yaml = yield* Effect.fromResult(Yaml.stringify({ packages: patterns }));
        const manifest = yield* S.encodeEffect(json)({ workspaces: { packages: fallback } });
        const handle = yield* MemoryFileSystem.makeHandle({
          "/repo/pnpm-workspace.yaml": yaml,
          "/repo/package.json": manifest,
        });
        const parsed = yield* WorkspacePatterns.read("/repo").pipe(
          Effect.provideService(FileSystem.FileSystem, handle.fileSystem)
        );
        assert.deepStrictEqual(parsed, patterns.length > 0 ? patterns : fallback);
        const normalized = yield* Effect.fromResult(Yaml.stringify({ packages: parsed }));
        yield* handle.fileSystem.writeFileString("/repo/pnpm-workspace.yaml", normalized);
        const pipe4 = yield* WorkspacePatterns.read("/repo").pipe(
          Effect.provideService(FileSystem.FileSystem, handle.fileSystem)
        );
        assert.deepStrictEqual(pipe4, parsed);
        const parsed6 = yield* Effect.fromResult(Yaml.parse(normalized));
        const stringify5 = yield* Effect.fromResult(
          Yaml.stringify({ packages: WorkspacePatterns.fromPnpmWorkspace(parsed6) })
        );
        assert.strictEqual(stringify5, normalized);
      }),
    runs
  );
});
