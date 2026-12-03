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
import { flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Str from "effect/String";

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

const PackageExportEntry = S.Union([S.String, S.Null, S.Array(S.Unknown), S.Record(S.String, S.Unknown)]);

type PackageExportEntries = Readonly<Record<string, typeof PackageExportEntry.Type>>;

type RuntimeExportTargets = Readonly<Record<string, typeof RuntimeExportTarget.Type | null>>;

type ExportTargetResolution = O.Option<O.Option<typeof RuntimeExportTarget.Type>>;

const RUNTIME_EXPORT_CONDITIONS = ["node", "import", "module-sync", "node-addons", "default"];

const INVALID_TARGET_SEGMENTS = [".", "..", "node_modules"];

const unmatchedExportTarget: ExportTargetResolution = O.none();

const refusedExportTarget: ExportTargetResolution = O.some(O.none());

const isConditionalExportTarget = S.is(S.Record(S.String, S.Unknown));

const PERCENT_ESCAPE_OR_CHARACTER = /%[0-9a-f]{2}|[\s\S]/gi;

const decodePercentEscape = ([token]: RegExpMatchArray): string =>
  Str.length(token) === 3 ? String.fromCharCode(Number.parseInt(Str.slice(1)(token), 16)) : token;

const decodePercentEscapes = (segment: string): string =>
  pipe(segment, Str.matchAll(PERCENT_ESCAPE_OR_CHARACTER), A.fromIterable, A.map(decodePercentEscape), A.join(""));

const hasNoInvalidTargetSegment = (target: string): boolean =>
  !A.some(pipe(target, Str.slice(2), Str.split(/[\\/]/)), (segment) =>
    A.contains(INVALID_TARGET_SEGMENTS, Str.toLowerCase(decodePercentEscapes(segment)))
  );

const RuntimeExportTarget = S.TemplateLiteral(["./", S.String]).check(
  S.makeFilter(hasNoInvalidTargetSegment, {
    description:
      "A package export target Node can load: a path that starts with ./ and has no ., .. or node_modules segment.",
  })
);

const isValidStringExportTarget = S.is(RuntimeExportTarget);

const resolveStringExportTarget = (target: string): ExportTargetResolution =>
  isValidStringExportTarget(target) ? O.some(O.some(target)) : refusedExportTarget;

const resolveArrayExportTarget = (targets: ReadonlyArray<unknown>): ExportTargetResolution => {
  const resolutions = A.map(targets, resolveExportTarget);
  return O.getOrElse(A.findFirst(resolutions, flow(O.flatten, O.isSome)), () =>
    A.isReadonlyArrayEmpty(resolutions) || A.some(resolutions, O.isSome) ? refusedExportTarget : unmatchedExportTarget
  );
};

const resolveConditionalExportTarget = (target: Readonly<Record<string, unknown>>): ExportTargetResolution =>
  A.findFirst(R.toEntries(target), ([condition, nested]) =>
    A.contains(RUNTIME_EXPORT_CONDITIONS, condition) ? resolveExportTarget(nested) : unmatchedExportTarget
  );

const resolveExportTarget = (target: unknown): ExportTargetResolution =>
  P.isString(target)
    ? resolveStringExportTarget(target)
    : A.isArray(target)
      ? resolveArrayExportTarget(target)
      : isConditionalExportTarget(target)
        ? resolveConditionalExportTarget(target)
        : refusedExportTarget;

const runtimeExportTarget = (target: unknown): typeof RuntimeExportTarget.Type | null =>
  resolveExportTarget(target).pipe(O.flatten, O.getOrNull);

/**
 * **Details**
 *
 * Each entry resolves the way Node resolves an ESM import of the subpath with
 * its default conditions (`node`, `import`, `module-sync`, `node-addons` and
 * `default`). A conditional object takes its first matching condition in key
 * order, and a nested object with no matching condition falls through to the
 * next key. An array takes its first element that resolves, skipping invalid
 * and `null` elements. A string target must start with `./` and contain no
 * `.`, `..` or `node_modules` segment, percent-encoded or not. A subpath
 * decodes to `null` when Node would not import it: a `null` target blocks it,
 * an invalid target is refused with `ERR_INVALID_PACKAGE_TARGET`, and an entry
 * that only names `types` has no runtime target.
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
    S.Record(S.String, S.NullOr(RuntimeExportTarget)),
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
