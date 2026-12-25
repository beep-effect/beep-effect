/**
 * Live matter lookup over a practice knowledge-graph bundle: the bundle
 * checks, the read-only database and the layer of the lookup port.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { DuckDb, DuckDbConnectionOptions } from "@beep/duckdb";
import { $LawPracticeServerId } from "@beep/identity/packages";
import { PracticeKgMatterLookup, PracticeKgMatterLookupError } from "@beep/law-practice-use-cases/server";
import { SchemaUtils } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constFalse } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { PracticeKgBundle, PracticeKgBundleContext } from "./PracticeKg.host.ts";
import { lookupPracticeKgMatters } from "./PracticeKg.matters.ts";
import { PracticeKgBundleManifest, PracticeKgSchemaVersions } from "./PracticeKg.schemas.ts";
import { PracticeKgReadScope } from "./PracticeKg.wall.ts";

const $I = $LawPracticeServerId.create("PracticeKg.matter-lookup");

class MentionRow extends S.Opaque<MentionRow, { readonly brand: unique symbol }>()(
  S.Struct({
    familyKey: S.NonEmptyString.annotateKey({ description: "Family key of a matter whose documents cite the number." }),
  }).pipe($I.annoteSchema("MentionRow", { description: "One matter whose docket documents mention a USPTO number." }))
) {}

const decodeMentionRows = S.decodeUnknownEffect(S.Array(MentionRow));

const bundleBuildApplicationTokenPattern = "\\b([0-9]{2}/[0-9]{3},?[0-9]{3})\\b";
const bundleBuildPatentTokenPattern = "\\b(?:US[ -]?)?([0-9]{1,2},[0-9]{3},[0-9]{3}|[0-9]{7,8})(?:\\s?[ABU][0-9])?\\b";

const mentionsSql = `
WITH wanted AS (
  SELECT DISTINCT regexp_replace(token, '[^0-9]', '', 'g') AS number
  FROM (
    SELECT UNNEST(regexp_extract_all($1, '${bundleBuildApplicationTokenPattern}', 1)) AS token
    UNION ALL
    SELECT UNNEST(regexp_extract_all($1, '${bundleBuildPatentTokenPattern}', 1)) AS token
  )
),
docket_docs AS (
  SELECT digest,
    CASE WHEN client IS NULL THEN docket_family ELSE client || '.' || docket_family END AS family_key,
    effective_name || ' ' || source_relative_path AS name_text
  FROM documents
  WHERE category = 'docket' AND docket_family IS NOT NULL AND EXISTS (SELECT 1 FROM wanted)
),
sources AS (
  SELECT d.family_key, t.text AS content FROM docket_docs d JOIN document_text t USING (digest)
  UNION ALL
  SELECT family_key, name_text AS content FROM docket_docs
),
tokens AS (
  SELECT family_key, UNNEST(regexp_extract_all(content, '${bundleBuildApplicationTokenPattern}', 1)) AS token FROM sources
  UNION ALL
  SELECT family_key, UNNEST(regexp_extract_all(content, '${bundleBuildPatentTokenPattern}', 1)) AS token FROM sources
)
SELECT DISTINCT m.family_key AS "familyKey"
FROM tokens t
JOIN matters m ON m.family_key = t.family_key
WHERE regexp_replace(t.token, '[^0-9]', '', 'g') IN (SELECT number FROM wanted)
ORDER BY 1`;

const mentionsFailed = (cause: unknown) =>
  PracticeKgMatterLookupError.make({
    cause,
    message: "Practice KG matter lookup could not read the documents that mention a number.",
  });

/**
 * Matter-lookup layer over an injected bundle DuckDB connection and manifest.
 *
 * **Gotchas**
 *
 * Provide a read-only DuckDB connection to the bundle's `practice.duckdb`
 * (`databaseOptions: { access_mode: "READ_ONLY" }`). DuckDB allows any number
 * of read-only processes on one file, which is what lets several services share
 * a bundle. Do not open the bundle's `kg.pglite` from a second process.
 *
 * **Example** (Wire the layer over a bundle)
 *
 * ```ts
 * import { DuckDb, DuckDbConnectionOptions } from "@beep/duckdb"
 * import { PracticeKgMatterLookupLive } from "@beep/law-practice-server"
 * import * as Layer from "effect/Layer";
 * const duckDb = DuckDb.makeNodeLayer(
 *   DuckDbConnectionOptions.make({
 *     databaseOptions: { access_mode: "READ_ONLY" },
 *     databasePath: "/corpus/staging/practice-kg-bundle/practice.duckdb"
 *   })
 * )
 * const matters = PracticeKgMatterLookupLive.pipe(Layer.provide(duckDb))
 *
 * console.log(typeof matters.pipe) // "function"
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const PracticeKgMatterLookupLive = Layer.effect(
  PracticeKgMatterLookup,
  Effect.gen(function* () {
    const db = yield* DuckDb;
    const dependencies = yield* Effect.context<DuckDb | PracticeKgBundle>();
    return PracticeKgMatterLookup.of({
      lookup: Effect.fn("PracticeKgMatterLookup.lookup")((request) =>
        lookupPracticeKgMatters(request, PracticeKgReadScope.cases.Unwalled.make({})).pipe(Effect.provide(dependencies))
      ),
      mentions: Effect.fn("PracticeKgMatterLookup.mentions")(function* (request) {
        const rows = yield* db
          .query(mentionsSql, [request.reference])
          .pipe(Effect.flatMap(decodeMentionRows), Effect.mapError(mentionsFailed));
        yield* Effect.annotateCurrentSpan({ docket_mentioning_family_count: A.length(rows) });
        return A.map(rows, (row) => row.familyKey);
      }),
    });
  })
);

/**
 * **Example** (Make a bundle error)
 *
 * ```ts
 * import { DocketKgBundleError } from "@beep/law-practice-server";
 *
 * console.log(DocketKgBundleError.make({ message: "Bundle directory is missing." }).message);
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DocketKgBundleError extends S.TaggedError<DocketKgBundleError, { readonly brand: unique symbol }>(
  $I`DocketKgBundleError`
)(
  "DocketKgBundleError",
  {
    cause: S.optionalKey(S.Defect({ includeStack: true }).pipe(S.overrideToEquivalence(SchemaUtils.alwaysEquivalent))),
    message: S.NonEmptyString.annotateKey({ description: "What is wrong with the bundle, naming the path." }),
  },
  $I.annoteError<DocketKgBundleError>("DocketKgBundleError", {
    description: "The practice knowledge-graph bundle could not be opened for the docket intake.",
  })
) {}

/**
 * **Example** (Make bundle options)
 *
 * ```ts
 * import { DocketKgBundleOptions } from "@beep/law-practice-server";
 *
 * console.log(DocketKgBundleOptions.make({ bundleDir: "bundle" }).bundleDir);
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocketKgBundleOptions extends S.Opaque<DocketKgBundleOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    bundleDir: S.NonEmptyString.annotateKey({
      description: "Directory holding `bundle.manifest.json` and `practice.duckdb`.",
    }),
  }).pipe($I.annoteSchema("DocketKgBundleOptions", { description: "Where the practice knowledge-graph bundle is." }))
) {}

class BundleFormatProbe extends S.Opaque<BundleFormatProbe, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.Record(S.String, S.String).annotateKey({ description: "Store format per store." }),
  }).pipe($I.annoteSchema("BundleFormatProbe", { description: "The store formats a bundle manifest declares." }))
) {}

const decodeFormatProbe = S.decodeUnknownEffect(S.fromJsonString(BundleFormatProbe));
const decodeManifest = S.decodeUnknownEffect(S.fromJsonString(PracticeKgBundleManifest));

const MANIFEST_FILE = "bundle.manifest.json";
const DATABASE_FILE = "practice.duckdb";
const SUPPORTED_DUCKDB_FORMAT: string = PracticeKgSchemaVersions.make({}).duckdb;

const bundleError = (message: string) => (cause: unknown) => DocketKgBundleError.make({ cause, message });

/**
 * A practice knowledge-graph bundle checked and ready to open read-only.
 *
 * **Example** (Read the database path of a bundle)
 *
 * ```ts
 * import type { DocketKgBundle } from "@beep/law-practice-server";
 *
 * const databasePath = (bundle: DocketKgBundle) => bundle.databasePath;
 * console.log(databasePath);
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocketKgBundle extends S.Opaque<DocketKgBundle, { readonly brand: unique symbol }>()(
  S.Struct({
    context: PracticeKgBundleContext.annotateKey({ description: "The bundle directory and its manifest." }),
    databasePath: S.NonEmptyString.annotateKey({ description: "Path of the bundle's `practice.duckdb`." }),
  }).pipe(
    $I.annoteSchema("DocketKgBundle", { description: "A practice knowledge-graph bundle checked and ready to open." })
  )
) {}

/**
 * Check a practice knowledge-graph bundle directory before anything opens it.
 *
 * **Details**
 *
 * The directory, its `bundle.manifest.json` and `practice.duckdb` must exist,
 * the manifest must decode, and its DuckDB store format must be the one this
 * package's practice-KG code reads (`PracticeKgSchemaVersions`, `5` today);
 * otherwise this fails with a {@link DocketKgBundleError} that names the path.
 * Nothing is opened: the checks only read the manifest and look for the
 * database file.
 *
 * **Example** (Check a bundle directory)
 *
 * ```ts
 * import { DocketKgBundleOptions, openDocketKgBundle } from "@beep/law-practice-server";
 * import * as Effect from "effect/Effect";
 * const checked = openDocketKgBundle(DocketKgBundleOptions.make({ bundleDir: "bundle" }));
 * console.log(Effect.isEffect(checked));
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const openDocketKgBundle = Effect.fn("DocketMatterLookup.openBundle")(function* (
  options: DocketKgBundleOptions
): Effect.fn.Return<DocketKgBundle, DocketKgBundleError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { bundleDir } = options;
  const isDirectory = yield* fs.stat(bundleDir).pipe(
    Effect.map((info) => info.type === "Directory"),
    Effect.orElseSucceed(constFalse)
  );
  if (!isDirectory) {
    return yield* DocketKgBundleError.make({ message: `Practice KG bundle directory "${bundleDir}" does not exist.` });
  }
  const manifestPath = path.join(bundleDir, MANIFEST_FILE);
  const manifestText = yield* fs
    .readFileString(manifestPath)
    .pipe(Effect.mapError(bundleError(`Practice KG bundle manifest "${manifestPath}" cannot be read.`)));
  const probe = yield* decodeFormatProbe(manifestText).pipe(
    Effect.mapError(bundleError(`Practice KG bundle manifest "${manifestPath}" is not a bundle manifest.`))
  );
  const format = O.getOrElse(O.fromUndefinedOr(probe.schemaVersion.duckdb), () => "none");
  if (format !== SUPPORTED_DUCKDB_FORMAT) {
    return yield* DocketKgBundleError.make({
      message: `Practice KG bundle at "${bundleDir}" uses DuckDB store format ${format}; the docket intake reads format ${SUPPORTED_DUCKDB_FORMAT}. Install a rebuilt bundle.`,
    });
  }
  const manifest = yield* decodeManifest(manifestText).pipe(
    Effect.mapError(bundleError(`Practice KG bundle manifest "${manifestPath}" is invalid.`))
  );
  const databasePath = path.join(bundleDir, DATABASE_FILE);
  const hasDatabase = yield* fs.exists(databasePath).pipe(Effect.orElseSucceed(constFalse));
  if (!hasDatabase) {
    return yield* DocketKgBundleError.make({ message: `Practice KG bundle database "${databasePath}" is missing.` });
  }
  yield* Effect.annotateCurrentSpan({ practice_kg_bundle_version: manifest.bundleVersion });
  return DocketKgBundle.make({ context: PracticeKgBundleContext.make({ bundleDir, manifest }), databasePath });
});

/**
 * The live matter lookup over a practice knowledge-graph bundle directory.
 *
 * **Details**
 *
 * Building the layer checks the bundle first: the directory, its
 * `bundle.manifest.json`, the DuckDB store format (`5`) and `practice.duckdb`
 * must all be there, or the layer fails with a {@link DocketKgBundleError}
 * that names the path. The database is opened read-only, so the lookup runs
 * beside the practice-KG host and any other reader. The bundle's `kg.pglite`
 * is never opened: it belongs to the host.
 *
 * **Example** (Wire the lookup over a bundle directory)
 *
 * ```ts
 * import { DocketKgBundleOptions, makePracticeKgMatterLookupLayer } from "@beep/law-practice-server";
 * import * as Layer from "effect/Layer";
 * const lookup = makePracticeKgMatterLookupLayer(DocketKgBundleOptions.make({ bundleDir: "bundle" }));
 * console.log(Layer.isLayer(lookup));
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makePracticeKgMatterLookupLayer = (
  options: DocketKgBundleOptions
): Layer.Layer<PracticeKgMatterLookup, DocketKgBundleError, FileSystem.FileSystem | Path.Path> =>
  Layer.unwrap(
    Effect.map(openDocketKgBundle(options), (bundle) =>
      PracticeKgMatterLookupLive.pipe(
        Layer.provide(
          Layer.merge(
            DuckDb.makeNodeLayer(
              DuckDbConnectionOptions.make({
                databaseOptions: { access_mode: "READ_ONLY" },
                databasePath: bundle.databasePath,
              })
            ),
            Layer.succeed(PracticeKgBundle, PracticeKgBundle.of(PracticeKgBundleContext.make(bundle.context)))
          )
        )
      )
    )
  );
