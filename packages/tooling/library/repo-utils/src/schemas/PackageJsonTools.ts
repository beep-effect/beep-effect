import { A } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as Effect from "effect/Effect";
import { identity, pipe } from "effect/Function";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Tuple from "effect/Tuple";
import { jsonStringifyPretty } from "../JsonUtils.ts";
import type { DomainError } from "../errors/index.ts";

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

const keyOrder = [
  "name",
  "version",
  "description",
  "keywords",
  "license",
  "private",
  "type",
  "packageManager",
  "workspaces",
  "homepage",
  "repository",
  "beep",
  "bugs",
  "author",
  "contributors",
  "maintainers",
  "funding",
  "scripts",
  "main",
  "module",
  "types",
  "typings",
  "exports",
  "imports",
  "browser",
  "bin",
  "man",
  "directories",
  "files",
  "sideEffects",
  "publishConfig",
  "config",
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "peerDependenciesMeta",
  "optionalDependencies",
  "bundleDependencies",
  "bundledDependencies",
  "overrides",
  "resolutions",
  "catalog",
  "resolutions#",
  "engines",
  "engineStrict",
  "os",
  "cpu",
  "libc",
  "devEngines",
  "preferGlobal",
  "readme",
  "typesVersions",
];
const sortedMaps = [
  "scripts",
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "resolutions",
  "resolutions#",
  "engines",
  "catalog",
  "browser",
  "peerDependenciesMeta",
  "bin",
];
const canonicalizeField = (key: string, value: unknown): unknown => {
  if (key === "exports") return canonicalizeExportsValue(value);
  if (key === "imports") return canonicalizeImportsValue(value);
  if (key === "publishConfig" && isStringRecord(value))
    return orderObjectKeys(
      value,
      publishConfigKeyOrder,
      canonicalizePublishConfigValue,
      canonicalizePublishConfigRestValue
    );
  if (key === "repository" && isStringRecord(value))
    return orderObjectKeys(value, ["type", "url", "directory"], (_, entry) => entry);
  return A.contains(sortedMaps, key) ? canonicalizeUnknownValue(value) : value;
};
const decodeManifest = S.decodeUnknownEffect(
  S.StructWithRest(S.Struct({ name: S.NonEmptyString }), [S.Record(S.String, S.Unknown)])
);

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
  const manifest = yield* decodeManifest(input);
  const normalized = orderObjectKeys(manifest, keyOrder, canonicalizeField);
  return yield* jsonStringifyPretty(normalized);
});
