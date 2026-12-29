import { $RepoUtilsId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import { NoSuchFileError } from "../errors/index.ts";

const $I = $RepoUtilsId.create("schemas/PackageJson");

/**
 * Render a string map field of scripts as a plain
 * record with its keys in sorted order.
 *
 * **Details**
 *
 * A `HashMap` keeps no insertion order, so every plain-record view of one is
 * sorted by key; the encoders of the map fields use the same ordering.
 *
 * **Example** (Render scripts as a sorted record)
 *
 * ```ts
 * import * as HashMap from "effect/HashMap"
 * import { toSortedRecord } from "@beep/repo-utils/schemas/PackageJson"
 *
 * console.log(toSortedRecord(HashMap.make(["test", "vitest"], ["build", "tsc -b"])))
 * // { build: "tsc -b", test: "vitest" }
 * ```
 *
 * @param map - The string map to render.
 * @returns A record holding the same entries, keys sorted.
 * @category utilities
 * @since 0.0.0
 */
export const toSortedRecord = (map: HashMap.HashMap<string, string>): R.ReadonlyRecord<string, string> =>
  pipe(
    A.fromIterable(map),
    A.sort(Order.mapInput(Order.String, ([key]: readonly [string, string]) => key)),
    R.fromEntries
  );

const recordToSortedHashMap = {
  decode: SchemaGetter.transformOptional((record: O.Option<{ readonly [key: string]: string }>) =>
    record.pipe(O.getOrElse(R.empty<string, string>), R.toEntries, HashMap.fromIterable, O.some)
  ),
  encode: SchemaGetter.transformOptional((map: O.Option<HashMap.HashMap<string, string>>) =>
    pipe(
      map,
      O.filter((entries) => !HashMap.isEmpty(entries)),
      O.map(toSortedRecord)
    )
  ),
};

/**
 * **Example** (Read workspace scripts)
 *
 * ```ts
 * import { PackageJson } from "@beep/repo-utils/schemas/PackageJson"
 *
 * console.log(PackageJson.make({ name: "demo" }).scripts)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PackageJson extends S.Class<PackageJson, { readonly brand: unique symbol }>($I`PackageJson`)(
  {
    name: S.NonEmptyString.check(S.isPattern(/^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/)),
    scripts: S.optionalKey(
      S.Record(S.String, S.NonEmptyString).check(
        S.makeFilter((record) => A.every(R.keys(record), S.is(S.NonEmptyString)))
      )
    ).pipe(
      S.decodeTo(S.HashMap(S.String, S.String), recordToSortedHashMap),
      S.withConstructorDefault(Effect.succeed(HashMap.empty<string, string>()))
    ),
  },
  $I.annote("PackageJson", { description: "The package name and script commands used by repository tasks." })
) {}

/**
 * Decode workspace names and scripts.
 *
 * **Example** (Decode a workspace)
 *
 * ```ts
 * import { decodePackageJsonEffect } from "@beep/repo-utils/schemas/PackageJson"
 *
 * console.log(decodePackageJsonEffect({ name: "demo" }))
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const decodePackageJsonEffect = S.decodeUnknownEffect(PackageJson);

const decodeUnknownFromJsonString = S.decodeEffect(S.fromJsonString(S.Unknown));

/**
 * Read a workspace name and its scripts from disk.
 *
 * **Example** (Read package.json from disk)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { readPackageJsonFile } from "@beep/repo-utils/schemas/PackageJson"
 *
 * const program = readPackageJsonFile("packages/example/package.json")
 * const name = Effect.map(program, (manifest) => manifest.name)
 * console.log(name)
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const readPackageJsonFile: (
  filePath: string
) => Effect.Effect<PackageJson, NoSuchFileError | S.SchemaError, FileSystem.FileSystem> = Effect.fn(
  function* (filePath) {
    const fs = yield* FileSystem.FileSystem;
    const content = yield* fs
      .readFileString(filePath)
      .pipe(
        Effect.mapError((error) =>
          NoSuchFileError.make({ path: filePath, message: `Failed to read package.json: ${error.message}` })
        )
      );
    const parsed = yield* decodeUnknownFromJsonString(content);
    return yield* decodePackageJsonEffect(parsed);
  }
);
