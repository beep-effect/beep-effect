/**
 * Canonical ordering and pretty encoding for repo package.json manifests.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { BrowserField, TypesVersionsField } from "@beep/package-json/ManifestFields";
import { PeerDependenciesMetaField } from "@beep/package-json/Package";
import { A } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as Effect from "effect/Effect";
import { identity, pipe } from "effect/Function";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Tuple from "effect/Tuple";
import { jsonStringifyPretty } from "../JsonUtils.ts";
import { encodePackageJsonEffect, PackageExports, PackageImports, PublishConfig } from "./PackageJson.ts";
import type { DomainError } from "../errors/index.ts";
import type { PackageJson } from "./PackageJson.ts";

const publishConfigKeyOrder = A.make("access", "tag", "registry", "provenance", "bin", "exports");

const isStringRecord = (value: unknown): value is Readonly<Record<string, unknown>> => P.isObject(value);

const sortStringRecord = <Value>(
  record: Readonly<Record<string, Value>>,
  normalizeValue: (value: Value) => Value
): Record<string, Value> =>
  pipe(
    R.toEntries(record),
    A.map(([key, value]) => Tuple.make(key, normalizeValue(value))),
    A.sort(Order.mapInput(Order.String, ([key]: [string, Value]) => key)),
    R.fromEntries
  );

const canonicalizeUnknownValue = (value: unknown): unknown => {
  if (A.isArray(value)) {
    return A.map(value, canonicalizeUnknownValue);
  }
  if (isStringRecord(value)) {
    return sortStringRecord(value, canonicalizeUnknownValue);
  }
  return value;
};

const canonicalizeEntryPointMap =
  (isSpecifierKey: (key: string) => boolean) =>
  (value: unknown): unknown => {
    const canonicalizeEntry = canonicalizeEntryPointMap(isSpecifierKey);
    if (A.isArray(value)) {
      return A.map(value, canonicalizeEntry);
    }
    if (!isStringRecord(value)) {
      return value;
    }
    return A.every(R.keys(value), isSpecifierKey)
      ? sortStringRecord(value, canonicalizeEntry)
      : R.map(value, canonicalizeEntry);
  };

const canonicalizeExportsValue = canonicalizeEntryPointMap(Str.startsWith("."));

const canonicalizeImportsValue = canonicalizeEntryPointMap(Str.startsWith("#"));

const canonicalizePublishConfigValue = (key: string, value: unknown): unknown => {
  if (key === "bin" && isStringRecord(value)) {
    return sortStringRecord(value, identity);
  }
  if (key === "exports") {
    return canonicalizeExportsValue(value);
  }
  return value;
};

const orderObjectKeys = (
  value: Readonly<Record<string, unknown>>,
  keyOrder: ReadonlyArray<string>,
  canonicalizeKnown: (key: string, value: unknown) => unknown,
  canonicalizeRest: (key: string, value: unknown) => unknown = (_, entry) => canonicalizeUnknownValue(entry)
): Record<string, unknown> => {
  let out = R.empty<string, unknown>();
  for (const key of keyOrder) {
    if (R.has(key)(value)) {
      out = R.set(out, key, canonicalizeKnown(key, O.getOrUndefined(R.get(value, key))));
    }
  }
  const remaining = pipe(
    R.toEntries(value),
    A.filter(([key]) => !A.contains(keyOrder, key)),
    A.sort(Order.mapInput(Order.String, ([key]: [string, unknown]) => key))
  );
  for (const [key, entryValue] of remaining) {
    out = R.set(out, key, canonicalizeRest(key, entryValue));
  }
  return out;
};

const canonicalizePublishConfigRestValue = (key: string, value: unknown): unknown => {
  if (key === "imports") {
    return canonicalizeImportsValue(value);
  }
  if (key === "typesVersions") {
    return value;
  }
  return canonicalizeUnknownValue(value);
};

const canonicalizePublishConfig = (
  value: NonNullable<PackageJson.Encoded["publishConfig"]>
): NonNullable<PackageJson.Encoded["publishConfig"]> =>
  isStringRecord(value)
    ? Result.getOrThrow(
        S.decodeUnknownResult(PublishConfig)(
          orderObjectKeys(
            value,
            publishConfigKeyOrder,
            canonicalizePublishConfigValue,
            canonicalizePublishConfigRestValue
          )
        )
      )
    : value;

const repositoryKeyOrder = A.make("type", "url", "directory");

const canonicalizeRepository = (
  value: NonNullable<PackageJson.Encoded["repository"]>
): NonNullable<PackageJson.Encoded["repository"]> =>
  P.isString(value) ? value : orderObjectKeys(value, repositoryKeyOrder, (_, entry) => entry);

const canonicalizePackageJsonEncoded = (encoded: PackageJson.Encoded): PackageJson.Encoded =>
  ({
    name: encoded.name,
    ...O.getSomesStruct({ version: O.fromUndefinedOr(encoded.version) }),
    ...O.getSomesStruct({ description: O.fromUndefinedOr(encoded.description) }),
    ...O.getSomesStruct({ keywords: O.fromUndefinedOr(encoded.keywords) }),
    ...O.getSomesStruct({ license: O.fromUndefinedOr(encoded.license) }),
    ...O.getSomesStruct({ private: O.fromUndefinedOr(encoded.private) }),
    ...O.getSomesStruct({ type: O.fromUndefinedOr(encoded.type) }),
    ...O.getSomesStruct({ packageManager: O.fromUndefinedOr(encoded.packageManager) }),
    ...O.getSomesStruct({ workspaces: O.fromUndefinedOr(encoded.workspaces) }),
    ...O.getSomesStruct({ homepage: O.fromUndefinedOr(encoded.homepage) }),
    ...O.getSomesStruct({ repository: O.map(O.fromUndefinedOr(encoded.repository), canonicalizeRepository) }),
    ...O.getSomesStruct({ beep: O.fromUndefinedOr(encoded.beep) }),
    ...O.getSomesStruct({ bugs: O.fromUndefinedOr(encoded.bugs) }),
    ...O.getSomesStruct({ author: O.fromUndefinedOr(encoded.author) }),
    ...O.getSomesStruct({ contributors: O.fromUndefinedOr(encoded.contributors) }),
    ...O.getSomesStruct({ maintainers: O.fromUndefinedOr(encoded.maintainers) }),
    ...O.getSomesStruct({ funding: O.fromUndefinedOr(encoded.funding) }),
    ...O.getSomesStruct({
      scripts: O.map(O.fromUndefinedOr(encoded.scripts), (scripts) => sortStringRecord(scripts, identity)),
    }),
    ...O.getSomesStruct({ main: O.fromUndefinedOr(encoded.main) }),
    ...O.getSomesStruct({ module: O.fromUndefinedOr(encoded.module) }),
    ...O.getSomesStruct({ types: O.fromUndefinedOr(encoded.types) }),
    ...O.getSomesStruct({ typings: O.fromUndefinedOr(encoded.typings) }),
    ...O.getSomesStruct({
      exports: O.map(O.fromUndefinedOr(encoded.exports), (exports) =>
        Result.getOrThrow(S.decodeUnknownResult(PackageExports)(canonicalizeExportsValue(exports)))
      ),
    }),
    ...O.getSomesStruct({
      imports: O.map(O.fromUndefinedOr(encoded.imports), (imports) =>
        Result.getOrThrow(S.decodeUnknownResult(PackageImports)(canonicalizeImportsValue(imports)))
      ),
    }),
    ...O.getSomesStruct({
      browser: O.map(O.fromUndefinedOr(encoded.browser), (browser) =>
        P.isString(browser)
          ? browser
          : Result.getOrThrow(S.decodeUnknownResult(BrowserField)(canonicalizeUnknownValue(browser)))
      ),
    }),
    ...O.getSomesStruct({
      bin: O.map(O.fromUndefinedOr(encoded.bin), (bin) => (P.isString(bin) ? bin : sortStringRecord(bin, identity))),
    }),
    ...O.getSomesStruct({ man: O.fromUndefinedOr(encoded.man) }),
    ...O.getSomesStruct({ directories: O.fromUndefinedOr(encoded.directories) }),
    ...O.getSomesStruct({ files: O.fromUndefinedOr(encoded.files) }),
    ...O.getSomesStruct({ sideEffects: O.fromUndefinedOr(encoded.sideEffects) }),
    ...O.getSomesStruct({
      publishConfig: O.map(O.fromUndefinedOr(encoded.publishConfig), (publishConfig) =>
        canonicalizePublishConfig(publishConfig)
      ),
    }),
    ...O.getSomesStruct({ config: O.fromUndefinedOr(encoded.config) }),
    ...O.getSomesStruct({
      dependencies: O.map(O.fromUndefinedOr(encoded.dependencies), (dependencies) =>
        sortStringRecord(dependencies, identity)
      ),
    }),
    ...O.getSomesStruct({
      devDependencies: O.map(O.fromUndefinedOr(encoded.devDependencies), (devDependencies) =>
        sortStringRecord(devDependencies, identity)
      ),
    }),
    ...O.getSomesStruct({
      peerDependencies: O.map(O.fromUndefinedOr(encoded.peerDependencies), (peerDependencies) =>
        sortStringRecord(peerDependencies, identity)
      ),
    }),
    ...O.getSomesStruct({
      peerDependenciesMeta: O.map(O.fromUndefinedOr(encoded.peerDependenciesMeta), (peerDependenciesMeta) =>
        Result.getOrThrow(
          S.decodeUnknownResult(PeerDependenciesMetaField)(canonicalizeUnknownValue(peerDependenciesMeta))
        )
      ),
    }),
    ...O.getSomesStruct({
      optionalDependencies: O.map(O.fromUndefinedOr(encoded.optionalDependencies), (optionalDependencies) =>
        sortStringRecord(optionalDependencies, identity)
      ),
    }),
    ...O.getSomesStruct({ bundleDependencies: O.fromUndefinedOr(encoded.bundleDependencies) }),
    ...O.getSomesStruct({ bundledDependencies: O.fromUndefinedOr(encoded.bundledDependencies) }),
    ...O.getSomesStruct({ overrides: O.fromUndefinedOr(encoded.overrides) }),
    ...O.getSomesStruct({
      resolutions: O.map(O.fromUndefinedOr(encoded.resolutions), (resolutions) =>
        sortStringRecord(resolutions, identity)
      ),
    }),
    ...O.getSomesStruct({
      catalog: O.map(O.fromUndefinedOr(encoded.catalog), (catalog) => sortStringRecord(catalog, identity)),
    }),
    ...O.getSomesStruct({
      "resolutions#": O.map(O.fromUndefinedOr(encoded["resolutions#"]), (value) => sortStringRecord(value, identity)),
    }),
    ...O.getSomesStruct({
      engines: O.map(O.fromUndefinedOr(encoded.engines), (engines) => sortStringRecord(engines, identity)),
    }),
    ...O.getSomesStruct({ engineStrict: O.fromUndefinedOr(encoded.engineStrict) }),
    ...O.getSomesStruct({ os: O.fromUndefinedOr(encoded.os) }),
    ...O.getSomesStruct({ cpu: O.fromUndefinedOr(encoded.cpu) }),
    ...O.getSomesStruct({ libc: O.fromUndefinedOr(encoded.libc) }),
    ...O.getSomesStruct({ devEngines: O.fromUndefinedOr(encoded.devEngines) }),
    ...O.getSomesStruct({ preferGlobal: O.fromUndefinedOr(encoded.preferGlobal) }),
    ...O.getSomesStruct({ readme: O.fromUndefinedOr(encoded.readme) }),
    ...O.getSomesStruct({
      typesVersions: O.map(O.fromUndefinedOr(encoded.typesVersions), (typesVersions) =>
        Result.getOrThrow(S.decodeResult(TypesVersionsField)(typesVersions))
      ),
    }),
  }) satisfies PackageJson.Encoded;

/**
 * Normalize an unknown package.json value into a canonical encoded object.
 *
 * **Details**
 *
 * Known record fields such as scripts and dependencies are sorted by key, while
 * unsupported package.json shapes still fail through {@link encodePackageJsonEffect}.
 * Unknown-but-schema-supported nested JSON is canonicalized recursively.
 *
 * Order that carries meaning is kept. Node matches `exports` and `imports`
 * condition keys in object order (`default` last) and tries array targets in
 * order, so only specifier keys (`.` subpaths, `#` imports) are sorted and
 * every condition object keeps its insertion order. TypeScript takes the first
 * matching `typesVersions` range, resolves equal-prefix patterns in key order
 * and tries each substitution in order, so `typesVersions` keeps its input
 * order at every level. The same rules hold for `imports` and `typesVersions`
 * inside `publishConfig`. A `repository` object lists `type`, `url` and
 * `directory` first and sorts any other key after them, and a `bin` map,
 * decoded to a `HashMap` with no source order, is sorted by key.
 *
 * **Example** (Normalize dependency key order)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { normalizePackageJsonEffect } from "@beep/repo-utils/schemas/PackageJsonTools"
 * const normalized = Effect.runSync(normalizePackageJsonEffect({
 *   name: "@beep/example",
 *   dependencies: { zod: "^4.0.0", effect: "catalog:" }
 * }))
 * console.log(Object.keys(normalized.dependencies ?? {})) // ["effect", "zod"]
 * ```
 *
 * @effects
 * Validates the package manifest through {@link encodePackageJsonEffect}, then
 * canonicalizes key ordering in memory; failures are reported as
 * `S.SchemaError`.
 * @category combinators
 * @since 0.0.0
 */
export const normalizePackageJsonEffect: (input: unknown) => Effect.Effect<PackageJson.Encoded, S.SchemaError> =
  Effect.fn("RepoUtils.PackageJsonTools.normalizePackageJson")(function* (input) {
    const encoded = yield* encodePackageJsonEffect(input);
    return canonicalizePackageJsonEncoded(encoded);
  });

/**
 * Encode an unknown package.json value to a canonical pretty JSON string.
 *
 * **Example** (Encode pretty package JSON)
 *
 * ```ts
 * import { encodePackageJsonCanonicalPrettyEffect } from "@beep/repo-utils/schemas/PackageJsonTools"
 * const program = encodePackageJsonCanonicalPrettyEffect({
 *   name: "@beep/example",
 *   version: "0.0.0"
 * })
 * console.log(program)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const encodePackageJsonCanonicalPrettyEffect: (
  input: unknown
) => Effect.Effect<string, S.SchemaError | DomainError> = Effect.fn(
  "RepoUtils.PackageJsonTools.encodePackageJsonCanonicalPretty"
)(function* (input) {
  const normalized = yield* normalizePackageJsonEffect(input);
  return yield* jsonStringifyPretty(normalized);
});
