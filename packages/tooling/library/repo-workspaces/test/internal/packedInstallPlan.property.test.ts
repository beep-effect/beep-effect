import { fcRuns } from "@beep/fc-runs/FastCheckRuns";
import {
  binTargetOf,
  consumerFiles,
  fileOverridesOf,
  overridePath,
  readPackedManifest,
  scrubEnv,
  unresolvedSpecifiers,
  versionOf,
} from "@beep/repo-workspaces/internal/packedInstallPlan";
import { assert, it } from "@effect/vitest";
import { assertDefined, assertSome, assertSuccess } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const ConsumerDocument = S.Struct({ dependencies: S.Record(S.String, S.String) });

const runs = { arbitrary: fcRuns(100) };
const Version = S.Struct({
  major: S.Int.check(S.isBetween({ minimum: 0, maximum: 1000 })),
  minor: S.Int.check(S.isBetween({ minimum: 0, maximum: 1000 })),
  patch: S.Int.check(S.isBetween({ minimum: 0, maximum: 1000 })),
});
const Specifier = S.Literals([
  "workspace:*",
  "catalog:",
  "catalog:peers",
  "link:../local",
  "file:./local.tgz",
  "file:/absolute.tgz",
  "^1.2.3",
  "latest",
]);
const Manifest = S.Struct({
  name: S.String,
  dependencies: S.Record(S.String, Specifier),
  optionalDependencies: S.Record(S.String, Specifier),
  peerDependencies: S.Record(S.String, Specifier),
  bin: S.Record(S.String, S.String),
});
const json = S.fromJsonString(S.Json);
const prettyJson = S.fromJsonString(S.Json, { space: 2 });
const pathsArbitrary = S.Array(S.String).pipe(Arbitrary.schema);

it.effect.prop(
  "version parsing is idempotent and preserves the final concrete version through rendering",
  [Arbitrary.schema(Version), Arbitrary.schema(Version)],
  ([first, last]) =>
    Effect.sync(() => {
      const previous = `${first.major}.${first.minor}.${first.patch}`;
      const expected = `${last.major}.${last.minor}.${last.patch}`;
      assertSome(versionOf(`startup\r\nv${previous}\r\nv${expected}\r\nfinished\r\n`), expected);
      assertSome(versionOf(expected), expected);
      assertSome(versionOf(`v${expected}\n`), expected);
    }),
  runs
);

it.effect.prop(
  "packed manifest parsing and bin lookup preserve serialized runtime facts and a canonical parse is idempotent",
  [Arbitrary.schema(Manifest)],
  ([manifest]) =>
    Effect.gen(function* () {
      const text = yield* S.encodeEffect(json)(manifest);
      const parsed = Result.getOrThrow(readPackedManifest(text));
      assert.strictEqual(parsed.name, manifest.name);
      assert.deepStrictEqual(parsed.bins, R.keys(manifest.bin));
      const expected = A.flatMap(["dependencies", "optionalDependencies", "peerDependencies"] as const, (field) =>
        A.flatMap(R.toEntries(manifest[field]), ([name, spec]) =>
          ["workspace:*", "catalog:", "catalog:peers", "link:../local", "file:./local.tgz"].includes(spec)
            ? [`${field}.${name}: ${spec}`]
            : []
        )
      );
      assert.deepStrictEqual(parsed.unresolved, expected);
      assertSuccess(unresolvedSpecifiers(text), expected);
      const argument = S.encodeEffect(json);
      const value3 = yield* S.decodeEffect(json)(text);
      const reparsedText = yield* argument(value3);
      assertSuccess(readPackedManifest(reparsedText), parsed);
      assertSuccess(unresolvedSpecifiers(reparsedText), expected);
      for (const [name, target] of R.toEntries(manifest.bin)) {
        assert.strictEqual(binTargetOf(text, name), target);
        assert.strictEqual(binTargetOf(reparsedText, name), target);
      }
      const name = parsed.name;
      assertDefined(name);
      const runtimeMaps = R.fromEntries(
        A.map(["dependencies", "optionalDependencies", "peerDependencies"] as const, (field) => {
          const entries = A.filter(parsed.unresolved, (entry) => Str.startsWith(`${field}.`)(entry));
          const dependencies = R.fromEntries(
            A.map(entries, (entry) => {
              const separator = O.getOrThrow(Str.lastIndexOf(": ")(entry));
              return [Str.slice(field.length + 1, separator)(entry), Str.slice(separator + 2)(entry)] as const;
            })
          );
          return [field, dependencies] as const;
        })
      );
      const parserFacts = {
        name,
        bin: R.fromEntries(A.map(parsed.bins, (bin) => [bin, "bin.js"] as const)),
        ...runtimeMaps,
      };
      const normalized = yield* S.encodeEffect(json)(parserFacts);
      assertSuccess(readPackedManifest(normalized), parsed);
      const argument1 = S.encodeEffect(json);
      const value4 = yield* S.decodeEffect(json)(normalized);
      const value1 = yield* argument1(value4);
      assert.strictEqual(
        value1,
        normalized,
        "rehydrating only the facts the parser returns, discarding resolved specs and bin targets, is stable"
      );
    }),
  runs
);

it.effect.prop(
  "file overrides preserve bare package paths and rewrapping the parsed map is idempotent",
  [pathsArbitrary],
  ([paths]) =>
    Effect.gen(function* () {
      const expected = R.fromEntries(A.map(paths, (path, index) => [`@scope/pkg${index}`, path] as const));
      const document = { overrides: R.map(expected, (path) => `file:${path}`) };
      const parsed = fileOverridesOf(document);
      assert.deepStrictEqual(parsed, expected);
      assert.deepStrictEqual(fileOverridesOf({ overrides: R.map(parsed, (path) => `file:${path}`) }), parsed);
      const argument2 = S.decodeEffect(json);
      const value5 = yield* S.encodeEffect(json)(document);
      const value2 = yield* argument2(value5);
      assert.deepStrictEqual(fileOverridesOf(value2), parsed);
    }),
  runs
);

it.effect.prop(
  "override normalization preserves paths and is idempotent on absolute tarball paths",
  [Arbitrary.schema(S.String)],
  ([suffix]) =>
    Effect.sync(() => {
      const path = `/packs/${suffix}`;
      const normalized = overridePath(`file:${path}`);
      assert.strictEqual(normalized, path);
      assert.strictEqual(overridePath(normalized), normalized);
      assert.strictEqual(overridePath(`file:${normalized}`), normalized);
    }),
  runs
);

it.effect.prop(
  "consumer formatting is deterministic and faithful to exact packed specs for every manager",
  [Arbitrary.schema(S.Literals(["npm", "pnpm", "yarn", "bun"])), Arbitrary.schema(S.String), Arbitrary.schema(Version)],
  ([manager, tarball, version]) =>
    Effect.gen(function* () {
      const input = {
        manager,
        version: `${version.major}.${version.minor}.${version.patch}`,
        carrier: { name: "carrier", tarball },
        overrides: { member: tarball },
        dependencies: { member: "^1", carrier: "^9", external: "^2" },
      };
      const files = yield* consumerFiles(input);
      const again = yield* consumerFiles(input);
      assert.deepStrictEqual(again, files);
      for (const file of files) {
        if (file.file === "package.json") {
          const argument3 = S.decodeUnknownEffect(ConsumerDocument);
          const value6 = yield* S.decodeEffect(json)(file.content);
          const document = yield* argument3(value6);
          assert.deepStrictEqual(document.dependencies, {
            carrier: `file:${tarball}`,
            member: `file:${tarball}`,
            external: "^2",
          });
          const argument4 = S.encodeEffect(prettyJson);
          const value7 = yield* S.decodeEffect(json)(file.content);
          assert.strictEqual(`${yield* argument4(value7)}\n`, file.content);
        }
      }
    }),
  runs
);

it.effect.prop(
  "environment scrubbing is idempotent and retains ordinary user context",
  [Arbitrary.schema(S.String)],
  ([value]) =>
    Effect.sync(() => {
      const clean = scrubEnv({
        HOME: value,
        GITHUB_ACTIONS: value,
        CI: value,
        npm_config_user_agent: value,
        YARN_NODE_LINKER: value,
        absent: undefined,
      });
      assert.deepStrictEqual(clean, { HOME: value, GITHUB_ACTIONS: value });
      assert.deepStrictEqual(scrubEnv(clean), clean);
    }),
  runs
);
