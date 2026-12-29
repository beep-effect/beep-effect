import { $RepoCliKitId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";

const $I = $RepoCliKitId.create("ManifestRead");
const TextMap = S.Record(S.String, S.String);
const JsonObject = S.Record(S.String, S.Unknown);
const parse = S.decodeEffect(S.fromJsonString(JsonObject));

/**
 * **Example** (Read a package name)
 *
 * ```ts
 * import { RepoManifest } from "@beep/repo-cli-kit/ManifestRead"
 *
 * console.log(RepoManifest.make({ name: "demo" }).name)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class RepoManifest extends S.Class<RepoManifest, { readonly brand: unique symbol }>($I`RepoManifest`)(
  {
    name: S.optionalKey(S.String),
    version: S.optionalKey(S.String),
    packageManager: S.optionalKey(S.String),
    private: S.optionalKey(S.Boolean),
    scripts: S.optionalKey(TextMap),
    catalog: S.optionalKey(TextMap),
    catalogs: S.optionalKey(S.Record(S.String, TextMap)),
    dependencies: S.optionalKey(TextMap),
    devDependencies: S.optionalKey(TextMap),
    peerDependencies: S.optionalKey(TextMap),
    optionalDependencies: S.optionalKey(TextMap),
    overrides: S.optionalKey(JsonObject),
    workspaces: S.optionalKey(S.Union([S.Array(S.String), JsonObject])),
  },
  $I.annote("RepoManifest", { description: "The package.json fields selected by a repository command." })
) {}

/**
 * A field available to manifest readers.
 *
 * @category type-level
 * @since 0.0.0
 */
export type ManifestField = keyof typeof RepoManifest.fields;

/**
 * A selected manifest field has the wrong JSON shape.
 *
 * **Example** (Describe a degraded `private` flag)
 *
 * ```ts
 * import { DegradedManifestFieldError } from "@beep/repo-cli-kit/ManifestRead"
 *
 * const error = DegradedManifestFieldError.make({
 *   message: "package.json field private is not a boolean.",
 *   fields: ["private"],
 * })
 * console.log(error.fields) // ["private"]
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DegradedManifestFieldError extends S.TaggedError<
  DegradedManifestFieldError,
  { readonly brand: unique symbol }
>($I`DegradedManifestFieldError`)(
  "DegradedManifestFieldError",
  {
    message: S.String,
    fields: S.Array(S.String),
  },
  $I.annoteError<DegradedManifestFieldError>("DegradedManifestFieldError", {
    description: "A package.json field the reader depends on is present but not in its JSON shape.",
  })
) {}

class PackageJsonSyntaxError extends S.TaggedError<PackageJsonSyntaxError, { readonly brand: unique symbol }>()(
  "PackageJsonSyntaxError",
  { message: S.String }
) {}
class PackageDecodeError extends S.TaggedError<PackageDecodeError, { readonly brand: unique symbol }>()(
  "PackageDecodeError",
  { message: S.String }
) {}

const project = (fields: ReadonlyArray<ManifestField>) => {
  const decode = S.decodeUnknownEffect(RepoManifest);
  return (input: typeof JsonObject.Type) =>
    decode(Struct.pick(input, fields)).pipe(
      Effect.mapError((error) =>
        DegradedManifestFieldError.make({
          message: error.message,
          fields: A.filter(fields, (field) => field in input && !S.is(RepoManifest.fields[field])(input[field])),
        })
      )
    );
};

/**
 * Read selected fields from strict JSON.
 *
 * **Example** (Read the name and private flag of a manifest)
 *
 * ```ts
 * import { manifestParser } from "@beep/repo-cli-kit/ManifestRead"
 * import * as Effect from "effect/Effect"
 *
 * const parse = manifestParser(["name", "private"])
 * const manifest = Effect.runSync(parse('{"name":"@beep/demo","private":true,"bin":7}'))
 * console.log(manifest.name, manifest.private) // @beep/demo true
 * ```
 *
 * @param fields - The fields the caller reads; each must keep its JSON shape when present.
 * @returns A parser from `package.json` text to the selected fields.
 * @category parsing
 * @since 0.0.0
 */
export const manifestParser = (fields: ReadonlyArray<ManifestField>) => {
  const read = project(fields);
  return (text: string) =>
    parse(text).pipe(
      Effect.mapError((error) => PackageJsonSyntaxError.make({ message: error.message })),
      Effect.flatMap(read)
    );
};

/**
 * Read selected fields from an already parsed manifest.
 *
 * **Example** (Decode a parsed manifest)
 *
 * ```ts
 * import { manifestDecoder } from "@beep/repo-cli-kit/ManifestRead"
 * import * as Effect from "effect/Effect"
 *
 * const decode = manifestDecoder(["name"])
 * const manifest = Effect.runSync(decode({ name: "@beep/demo" }))
 * console.log(manifest.name) // @beep/demo
 * ```
 *
 * @param fields - The fields the caller reads; each must keep its JSON shape when present.
 * @returns A decoder from a parsed `package.json` value to the selected fields.
 * @category parsing
 * @since 0.0.0
 */
export const manifestDecoder = (fields: ReadonlyArray<ManifestField>) => {
  const decode = S.decodeUnknownEffect(JsonObject);
  const read = project(fields);
  return (input: unknown) =>
    decode(input).pipe(
      Effect.mapError((error) => PackageDecodeError.make({ message: error.message })),
      Effect.flatMap(read)
    );
};
