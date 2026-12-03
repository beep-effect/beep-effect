/**
 * Schemas for a generated Markdown index directory: one generated file and one
 * difference between the committed directory and what the generator produces.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

const $I = $RepoCliId.create("commands/IdiomIndex/IdiomIndex.model");

/**
 * **Example** (Describe a generated file)
 *
 * ```ts import.meta.vitest name="Describe a generated file"
 * import { IdiomIndexFile } from "@beep/repo-cli/commands/IdiomIndex"
 *
 * const file = IdiomIndexFile.make({ file: "time.md", entries: 2, content: "# time\n" })
 * file.entries // => 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomIndexFile extends S.Opaque<IdiomIndexFile, { readonly brand: unique symbol }>()(
  S.Struct({
    file: S.String,
    entries: S.Natural,
    content: S.String,
  }).pipe(
    $I.annoteSchema("IdiomIndexFile", {
      description:
        "One generated file of an idiom index directory: its name, how many index rows it holds and its full text.",
    })
  )
) {}

/**
 * **Example** (Name a drift kind)
 *
 * ```ts import.meta.vitest name="Name a drift kind"
 * import { IdiomIndexDriftChange } from "@beep/repo-cli/commands/IdiomIndex"
 *
 * IdiomIndexDriftChange.Enum.extra // => "extra"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const IdiomIndexDriftChange = LiteralKit(["missing", "changed", "extra"]).pipe(
  $I.annoteSchema("IdiomIndexDriftChange", {
    description:
      "How a committed idiom index file differs from the generated one: missing, changed, or extra (committed but no longer generated).",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type IdiomIndexDriftChange = typeof IdiomIndexDriftChange.Type;

/**
 * **Example** (Report a missing file)
 *
 * ```ts import.meta.vitest name="Report a missing file"
 * import { IdiomIndexDrift } from "@beep/repo-cli/commands/IdiomIndex"
 *
 * const drift = IdiomIndexDrift.make({ file: "README.md", change: "missing" })
 * drift.change // => "missing"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomIndexDrift extends S.Opaque<IdiomIndexDrift, { readonly brand: unique symbol }>()(
  S.Struct({
    file: S.String,
    change: IdiomIndexDriftChange,
  }).pipe(
    $I.annoteSchema("IdiomIndexDrift", {
      description: "One difference between a committed idiom index directory and what its generator produces.",
    })
  )
) {}

const PackageExportEntry = S.Union([S.String, S.Null, S.Record(S.String, S.Unknown)]);

type PackageExportEntries = Readonly<Record<string, typeof PackageExportEntry.Type>>;

type RuntimeExportTargets = Readonly<Record<string, string | null>>;

const RUNTIME_EXPORT_CONDITIONS = ["node", "import", "default"];

const isConditionalExportTarget = S.is(S.Record(S.String, S.Unknown));

const matchedExportTarget = (target: unknown): O.Option<string | null> =>
  P.isString(target) || P.isNull(target)
    ? O.some(target)
    : isConditionalExportTarget(target)
      ? A.findFirst(R.toEntries(target), ([condition, nested]) =>
          A.contains(RUNTIME_EXPORT_CONDITIONS, condition) ? matchedExportTarget(nested) : O.none()
        )
      : O.some(null);

const runtimeExportTarget = (target: unknown): string | null => O.getOrNull(matchedExportTarget(target));

/**
 * **Details**
 *
 * A conditional entry resolves through its first `node`, `import` or `default`
 * condition, in key order, the way Node resolves an ESM import: a `null` under
 * the first matching condition blocks the subpath, and a nested object with no
 * matching condition falls through to the next key. Any other value under a
 * matching condition is an invalid target that Node refuses with
 * `ERR_INVALID_PACKAGE_TARGET`, so it also decodes to `null`. An entry that only
 * names `types` has no runtime target and decodes to `null`, like a blocked
 * subpath.
 *
 * **Example** (Resolve conditional exports to runtime targets)
 *
 * ```ts import.meta.vitest name="Resolve conditional exports to runtime targets"
 * import { RuntimePackageExports } from "@beep/repo-cli/commands/IdiomIndex"
 * import * as S from "effect/Schema"
 *
 * const exports = S.decodeUnknownSync(RuntimePackageExports)({
 *   "./Schema": "./dist/Schema.js",
 *   "./Html": { types: "./src/Html.d.ts" },
 *   "./Node": { types: "./dist/Node.d.ts", import: "./dist/Node.js" },
 *   "./Browser": { node: null, default: "./dist/Browser.js" },
 *   "./internal/*": null,
 * })
 * exports["./Html"] // => null
 * exports["./Node"] // => "./dist/Node.js"
 * exports["./Browser"] // => null
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RuntimePackageExports = S.Record(S.String, PackageExportEntry).pipe(
  S.decodeTo(
    S.Record(S.String, S.NullOr(S.String)),
    SchemaTransformation.transform({
      decode: (entries: PackageExportEntries): RuntimeExportTargets => R.map(entries, runtimeExportTarget),
      encode: (targets: RuntimeExportTargets): PackageExportEntries => targets,
    })
  ),
  $I.annoteSchema("RuntimePackageExports", {
    description:
      "A package.json exports map resolved to the runtime target of each subpath: a relative path, or null when the subpath is blocked or ships types only.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type RuntimePackageExports = typeof RuntimePackageExports.Type;
