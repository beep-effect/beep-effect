/**
 * The `beep models` check orchestrator, the composed default layer, and the
 * facade over the group's service modules.
 *
 * **Details**
 *
 * The catalog, manifest, and locator services live in their own role files;
 * this module composes them into one `check` run and re-exports them so
 * callers keep a single import surface. Slice 1 is read-only — no service
 * writes a projection target.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { CatalogDiff } from "@beep/ai-sync/ModelCatalog.schemas";
import { $RepoCliId } from "@beep/identity/packages";
import { A, O } from "@beep/utils";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as S from "effect/Schema";
import { askingBenjaminTargets, readAskingBenjaminSource } from "./internal/AskingBenjamin.ts";
import {
  ModelsCatalog,
  ModelsCatalogLive,
  ModelsCatalogOptions,
  ModelsCatalogSourcesLive,
  ModelsLedger,
  ModelsLedgerLive,
} from "./Models.catalog.service.ts";
import { catalogModelsById, diffSnapshots } from "./Models.diff.ts";
import { ModelsCommandError } from "./Models.errors.ts";
import { bindLocatorModel, ModelsLocatorReader, ModelsLocatorReaderLive } from "./Models.locator.service.ts";
import { isEffortAllowedOnSurface, ModelsLocatorWrite } from "./Models.manifest.schemas.ts";
import { ModelsManifestStore, ModelsManifestStoreLive } from "./Models.manifest.service.ts";
import { ModelsTargetFile, ModelsTargetLocation, resolveTargetPath } from "./Models.paths.ts";
import { expectedLocatorValue, renderGeneratedBlockBody } from "./Models.render.ts";
import { DriftFinding, ManualVerification, ModelsCheckReport } from "./Models.report.schemas.ts";
import { modelsCheckOnlyFormat, modelsEligibility } from "./Models.spans.ts";
import type { CatalogModel, CatalogSource, ModelId } from "@beep/ai-sync/ModelCatalog.schemas";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as HttpClient from "effect/http/HttpClient";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { ModelsCatalogSources } from "./Models.catalog.service.ts";
import type {
  ModelsCatalogError,
  ModelsLedgerError,
  ModelsLocatorError,
  ModelsManifestError,
} from "./Models.errors.ts";
import type { ModelsLocatorReaderShape } from "./Models.locator.service.ts";
import type {
  BindingFilter,
  Locator,
  LocatorBinding,
  ModelBinding,
  ModelSyncTarget,
  ModelsManifest,
  RoutingSurface,
} from "./Models.manifest.schemas.ts";
import type { DriftKind } from "./Models.report.schemas.ts";

const $I = $RepoCliId.create("commands/Models/Models.service");

/**
 * Catalog-side services: the I/O seam, the layered catalog, and the ledger.
 *
 * @category services
 * @since 0.0.0
 */
export * from "./Models.catalog.service.ts";
/**
 * Per-grammar locator readers.
 *
 * @category services
 * @since 0.0.0
 */
export * from "./Models.locator.service.ts";
/**
 * The operator-manifest store.
 *
 * @category services
 * @since 0.0.0
 */
export * from "./Models.manifest.service.ts";
/**
 * Paths, path-shaped constants, and shared file access.
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "./Models.paths.ts";

/**
 * **Example** (Describe one check run)
 *
 * ```ts
 * import { ModelsCheckOptions } from "@beep/repo-cli/commands/Models"
 *
 * const options = ModelsCheckOptions.make({
 *   home: "/home/op",
 *   repo: "/repo",
 *   manifestPath: "/home/op/.config/beep/models.yaml",
 *   offline: false
 * })
 * console.log(options.repo) // "/repo"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ModelsCheckOptions extends S.Opaque<ModelsCheckOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    home: S.NonEmptyString,
    repo: S.NonEmptyString,
    manifestPath: S.NonEmptyString,
    offline: S.Boolean,
  }).pipe(
    $I.annoteSchema("ModelsCheckOptions", {
      description: "Both trees, the manifest path, and the offline flag one check run executes under.",
    })
  )
) {}

/**
 * Orchestrates manifest, catalog, diff, and drift into one report.
 *
 * @category services
 * @since 0.0.0
 */
export interface ModelsCheckShape {
  readonly run: (
    options: ModelsCheckOptions
  ) => Effect.Effect<
    ModelsCheckReport,
    ModelsCommandError,
    | ModelsCatalog
    | ModelsLedger
    | ModelsManifestStore
    | ModelsLocatorReader
    | ModelsCatalogSources
    | FileSystem.FileSystem
    | Path.Path
  >;
}

/**
 * The `check` orchestrator.
 *
 * **Details**
 *
 * An id is reported unknown only when a catalog covering its surface answered;
 * no overlay enumerates direct Anthropic (`claude-code`) or Junie (`junie-cli`)
 * models. A per-model pointer is resolved against the model its binding names
 * now, before every read. Catalog availability and file drift are independent:
 * a finding keeps the target's actual value even when a live overlay drops the
 * model. A target path that leaves its declared root is never opened, and its
 * `optional` flag does not excuse it.
 *
 * **Gotchas**
 *
 * An offline run suppresses the catalog diff: the availability overlays report
 * different effort ladders than upstream, so a projected diff would be a wall
 * of phantom `levelsChanged`. Such a run returns an empty `diff` and reports
 * `diffScope: "suppressed-offline"` — read that field before treating an empty
 * diff as "no upstream churn". An offline run also never records its snapshot
 * as the ledger baseline: it omits the upstream layer, so the next online run
 * would report every upstream-only model as `added`.
 *
 * **Example** (Describe a check run)
 *
 * ```ts
 * import { ModelsCheck, ModelsCheckOptions } from "@beep/repo-cli/commands/Models"
 * import * as Effect from "effect/Effect"
 *
 * const program = ModelsCheck.use((check) =>
 *   check.run(ModelsCheckOptions.make({ home: "/home/op", repo: "/repo", manifestPath: "/home/op/models.yaml", offline: true }))
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class ModelsCheck extends Context.Service<ModelsCheck, ModelsCheckShape>()($I`ModelsCheck`) {}

const bindingKey = (role: string, surface: string): string => `${role}::${surface}`;

const surfaceOverlay = (surface: RoutingSurface): O.Option<CatalogSource> =>
  Match.value(surface).pipe(
    Match.whenOr("codex-cli", "codex-plugin", "jetbrains-codex", () => O.some<CatalogSource>("codex-cache")),
    Match.when("grok-cli", () => O.some<CatalogSource>("grok-cache")),
    Match.when("cursor-seat", () => O.some<CatalogSource>("cursor-agent")),
    Match.when("proxy-workflow", () => O.some<CatalogSource>("proxy-v1-models")),
    Match.whenOr("claude-code", "junie-cli", "antigravity", O.none<CatalogSource>),
    Match.exhaustive
  );

const availableOnSurface = (model: CatalogModel, surface: RoutingSurface): boolean =>
  Match.value(surface).pipe(
    Match.whenOr("codex-cli", "codex-plugin", "jetbrains-codex", () => model.availability.codexCli),
    Match.when("grok-cli", () => model.availability.grokCli),
    Match.when("cursor-seat", () => model.availability.cursor),
    Match.when("proxy-workflow", () => model.availability.proxy),
    Match.whenOr("claude-code", "junie-cli", "antigravity", () => true),
    Match.exhaustive
  );

const finding = (
  target: ModelSyncTarget,
  locator: Locator,
  current: O.Option<string>,
  expected: string,
  kind: DriftKind
): DriftFinding =>
  DriftFinding.make({
    targetId: target.id,
    path: target.path,
    locator,
    current,
    expected,
    kind,
  });

/**
 * Select manifest bindings using the existing generated-block filter contract.
 *
 * **Example** (Select ordinary Codex bindings)
 *
 * ```ts
 * import { BindingFilter, filterBindings, seedModelsManifest } from "@beep/repo-cli/commands/Models"
 * console.log(filterBindings(seedModelsManifest, BindingFilter.make({ roles: ["codex.heavy"], surfaces: ["codex-cli"] })).length)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const filterBindings: {
  (filter: BindingFilter): (manifest: ModelsManifest) => ReadonlyArray<ModelBinding>;
  (manifest: ModelsManifest, filter: BindingFilter): ReadonlyArray<ModelBinding>;
} = dual(
  2,
  (manifest: ModelsManifest, filter: BindingFilter): ReadonlyArray<ModelBinding> =>
    A.filter(
      manifest.bindings,
      (candidate) =>
        (A.isReadonlyArrayEmpty(filter.roles) || A.contains(filter.roles, candidate.role)) &&
        (A.isReadonlyArrayEmpty(filter.surfaces) || A.contains(filter.surfaces, candidate.surface))
    )
);

const absentModelProblem = (
  binding: ModelBinding,
  reference: LocatorBinding,
  answered: ReadonlyArray<CatalogSource>
): O.Option<DriftKind> => {
  const catalogAnswered =
    binding.surface !== "junie-cli" &&
    (A.contains(answered, "router-for-me") ||
      O.exists(surfaceOverlay(binding.surface), (source) => A.contains(answered, source)));
  if (catalogAnswered) return O.some<DriftKind>("unknown-model");
  const invalidEffort = O.exists(binding.effort, (effort) => !isEffortAllowedOnSurface(binding.surface, effort));
  return invalidEffort || (reference.field !== "model" && O.isNone(binding.effort))
    ? O.some<DriftKind>("invalid-effort")
    : O.none<DriftKind>();
};

const bindingProblem = (
  binding: ModelBinding,
  reference: LocatorBinding,
  models: HashMap.HashMap<ModelId, CatalogModel>,
  answered: ReadonlyArray<CatalogSource>
): O.Option<DriftKind> => {
  const model = HashMap.get(models, binding.modelId);
  if (O.isNone(model)) return absentModelProblem(binding, reference, answered);

  const overlayAnswered = O.exists(surfaceOverlay(binding.surface), (source) => A.contains(answered, source));
  if (overlayAnswered && !availableOnSurface(model.value, binding.surface)) {
    return O.some<DriftKind>("unknown-model");
  }

  const levels = Match.value(binding.surface).pipe(
    Match.whenOr("codex-cli", "codex-plugin", "jetbrains-codex", () => model.value.codexLevels),
    Match.when("grok-cli", () => model.value.grokLevels),
    Match.when("proxy-workflow", () => model.value.upstreamLevels),
    Match.whenOr("claude-code", "cursor-seat", "junie-cli", "antigravity", () => []),
    Match.exhaustive
  );
  const effortInvalid = O.exists(
    binding.effort,
    (effort) =>
      !isEffortAllowedOnSurface(binding.surface, effort) ||
      (A.isReadonlyArrayNonEmpty(levels) && !A.contains(levels, effort))
  );
  const effortMissing = reference.field !== "model" && O.isNone(binding.effort);

  return effortInvalid || effortMissing ? O.some<DriftKind>("invalid-effort") : O.none<DriftKind>();
};

interface LocatorCheckInput {
  readonly answered: ReadonlyArray<CatalogSource>;
  readonly askingBenjamin: O.Option<string>;
  readonly bindings: HashMap.HashMap<string, ModelBinding>;
  readonly file: ModelsTargetFile;
  readonly locator: Locator;
  readonly manifest: ModelsManifest;
  readonly manual: Array<ManualVerification>;
  readonly models: HashMap.HashMap<ModelId, CatalogModel>;
  readonly reader: ModelsLocatorReaderShape;
  readonly target: ModelSyncTarget;
}

const expectedFor = (input: LocatorCheckInput): O.Option<string> => {
  const locator = input.locator;
  if (locator._tag === "asking-benjamin-block") return input.askingBenjamin;
  if (locator._tag === "md-generated-block") {
    return O.some(
      renderGeneratedBlockBody(
        filterBindings(input.manifest, locator.filter),
        input.manifest.superseded,
        locator.includeSuperseded
      )
    );
  }

  return pipe(
    HashMap.get(input.bindings, bindingKey(locator.binding.role, locator.binding.surface)),
    O.flatMap((binding) => expectedLocatorValue(binding, locator.binding.field, locator.render))
  );
};

const bindingFinding = (input: LocatorCheckInput, expected: O.Option<string>): O.Option<DriftFinding> => {
  const locator = input.locator;
  if (locator._tag === "md-generated-block" || locator._tag === "asking-benjamin-block") {
    return O.none<DriftFinding>();
  }

  const reference = locator.binding;
  const binding = HashMap.get(input.bindings, bindingKey(reference.role, reference.surface));
  if (O.isNone(binding)) {
    return O.some(
      finding(
        input.target,
        input.locator,
        O.none(),
        `a binding for ${reference.role} x ${reference.surface}`,
        "unknown-model"
      )
    );
  }

  return O.map(bindingProblem(binding.value, reference, input.models, input.answered), (kind) =>
    finding(
      input.target,
      input.locator,
      O.none(),
      O.getOrElse(expected, () => binding.value.modelId),
      kind
    )
  );
};

const boundLocator = (input: LocatorCheckInput): Locator =>
  input.locator._tag === "md-generated-block" || input.locator._tag === "asking-benjamin-block"
    ? input.locator
    : O.match(HashMap.get(input.bindings, bindingKey(input.locator.binding.role, input.locator.binding.surface)), {
        onNone: () => input.locator,
        onSome: (binding) => bindLocatorModel(input.locator, binding.modelId),
      });

const readCurrentLocator = Effect.fnUntraced(function* (input: LocatorCheckInput) {
  if (O.isNone(modelsCheckOnlyFormat(input.locator))) {
    const eligible = yield* modelsEligibility(input.file.absolutePath, [
      ModelsLocatorWrite.make({ locator: boundLocator(input), expected: "" }),
    ]);
    if (eligible._tag === "absent-owned-path") return O.none();
    if (eligible._tag !== "eligible")
      return O.some(
        `Unsupported ${input.locator._tag === "json-key" ? "JSON" : "TOML"} form: ${eligible._tag}: ${eligible.message}`
      );
    return yield* input.reader.read(
      ModelsTargetFile.make({
        ...input.file,
        content: eligible.content,
        absolutePath: eligible.actual,
      }),
      boundLocator(input)
    );
  }
  return yield* input.reader.read(input.file, boundLocator(input));
});

const checkLocator = Effect.fnUntraced(function* (
  input: LocatorCheckInput
): Effect.fn.Return<O.Option<DriftFinding>, ModelsLocatorError, Path.Path | FileSystem.FileSystem> {
  const current = yield* readCurrentLocator(input);
  if (O.isSome(modelsCheckOnlyFormat(input.locator)))
    input.manual.push(
      ManualVerification.make({
        targetId: input.target.id,
        path: input.target.path,
        locator: input.locator,
        current,
      })
    );
  const expected = expectedFor(input);
  const upstreamProblem = bindingFinding(input, expected);
  if (O.isSome(upstreamProblem)) {
    // biome-ignore lint/plugin/prefer-schema-make-option: Fail closed: None reads as a pass here, so a refused input must throw
    return O.some(
      DriftFinding.make({
        ...upstreamProblem.value,
        current,
      })
    );
  }

  if (O.isNone(expected)) {
    return O.some(finding(input.target, input.locator, O.none(), "a renderable binding value", "invalid-effort"));
  }

  if (O.isNone(current)) {
    return O.some(finding(input.target, input.locator, O.none(), expected.value, "missing-locator"));
  }

  const unsupported = /^Unsupported (?:shell|YAML|XML|JSON|TOML) form/.test(current.value);
  return !unsupported && current.value === expected.value
    ? O.none<DriftFinding>()
    : O.some(finding(input.target, input.locator, current, expected.value, "stale"));
});

const makeCheck = (): ModelsCheckShape => ({
  run: Effect.fn("ModelsCheck.run")(
    function* (options: ModelsCheckOptions) {
      const store = yield* ModelsManifestStore;
      const catalog = yield* ModelsCatalog;
      const ledger = yield* ModelsLedger;
      const reader = yield* ModelsLocatorReader;
      const fs = yield* FileSystem.FileSystem;

      const manifest = yield* store.load(options.manifestPath);
      const askingBenjamin = yield* readAskingBenjaminSource(options.repo);
      const targets = O.isSome(askingBenjamin) ? [...manifest.targets, ...askingBenjaminTargets] : manifest.targets;
      const snapshot = yield* catalog.snapshot(
        ModelsCatalogOptions.make({ home: options.home, offline: options.offline })
      );
      const previous = yield* ledger.latest(options.home);
      if (!options.offline) {
        yield* ledger.record(options.home, snapshot);
      }

      const diff = options.offline
        ? CatalogDiff.make({ added: [], removed: [], levelsChanged: [] })
        : diffSnapshots(previous, snapshot);
      const models = catalogModelsById(snapshot.models);
      const answered = snapshot.summary.sources;
      const bindings = HashMap.fromIterable(
        A.map(manifest.bindings, (entry) => [bindingKey(entry.role, entry.surface), entry] as const)
      );
      const boundModels = HashSet.fromIterable(A.map(manifest.bindings, (binding) => binding.modelId));
      const supersededModels = HashSet.fromIterable(A.map(manifest.superseded, (entry) => entry.id));

      const manual: Array<ManualVerification> = [];
      const currentInstructionTargets: Array<string> = [];
      const findings = yield* Effect.forEach(
        targets,
        Effect.fnUntraced(function* (target: ModelSyncTarget) {
          const resolved = resolveTargetPath(
            ModelsTargetLocation.make({
              root: target.root,
              path: target.path,
              home: options.home,
              repo: options.repo,
            })
          );

          if (O.isNone(resolved)) {
            return A.map(target.locators, (locator) =>
              finding(target, locator, O.none(), `a path inside the ${target.root} root`, "missing-file")
            );
          }

          const absolutePath = resolved.value;
          const exists = yield* fs.exists(absolutePath).pipe(Effect.orElseSucceed(() => false));

          if (!exists) {
            return target.optional
              ? ([] as ReadonlyArray<DriftFinding>)
              : A.map(target.locators, (locator) => finding(target, locator, O.none(), absolutePath, "missing-file"));
          }

          const content = A.some(target.locators, (locator) => O.isSome(modelsCheckOnlyFormat(locator)))
            ? yield* fs.readFileString(absolutePath).pipe(Effect.orElseSucceed(() => ""))
            : "";
          const file = ModelsTargetFile.make({ root: target.root, absolutePath, content });

          const drift = yield* Effect.forEach(
            target.locators,
            (locator) =>
              checkLocator({
                askingBenjamin,
                manual,
                answered,
                bindings,
                file,
                locator,
                manifest,
                models,
                reader,
                target,
              }),
            { concurrency: 1 }
          ).pipe(Effect.map(A.getSomes));
          if (A.isReadonlyArrayEmpty(drift) && A.contains(askingBenjaminTargets, target))
            currentInstructionTargets.push(target.path);
          return drift;
        }),
        { concurrency: 1 }
      ).pipe(Effect.map(A.flatten));

      return ModelsCheckReport.make({
        catalog: snapshot.summary,
        diff,
        diffScope: options.offline ? "suppressed-offline" : "full",
        findings,
        currentInstructionTargets,
        manual,
        candidates: pipe(
          snapshot.models,
          A.filter(
            (model) =>
              model.availability.codexCli &&
              !HashSet.has(boundModels, model.id) &&
              !HashSet.has(supersededModels, model.id)
          ),
          A.map((model) => model.id)
        ),
        hasDrift: A.isReadonlyArrayNonEmpty(findings),
      });
    },
    Effect.catchTags({
      ModelsCatalogError: (error: ModelsCatalogError) => Effect.fail(ModelsCommandError.fromInternal(error)),
      ModelsLedgerError: (error: ModelsLedgerError) => Effect.fail(ModelsCommandError.fromInternal(error)),
      ModelsLocatorError: (error: ModelsLocatorError) => Effect.fail(ModelsCommandError.fromInternal(error)),
      ModelsManifestError: (error: ModelsManifestError) => Effect.fail(ModelsCommandError.fromInternal(error)),
    })
  ),
});

/**
 * Live check orchestrator; every collaborator is supplied per call.
 *
 * **Example** (Confirm the layer)
 *
 * ```ts
 * import { ModelsCheckLive } from "@beep/repo-cli/commands/Models"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(ModelsCheckLive)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const ModelsCheckLive: Layer.Layer<ModelsCheck> = Layer.succeed(ModelsCheck, ModelsCheck.of(makeCheck()));

/**
 * Every live `beep models` service, composed.
 *
 * **Example** (Confirm the composed layer)
 *
 * ```ts
 * import { ModelsLive } from "@beep/repo-cli/commands/Models"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(ModelsLive)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const ModelsLive: Layer.Layer<
  ModelsCatalog | ModelsCatalogSources | ModelsCheck | ModelsLedger | ModelsLocatorReader | ModelsManifestStore,
  never,
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | HttpClient.HttpClient
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
> = Layer.mergeAll(
  ModelsCatalogLive,
  ModelsCatalogSourcesLive,
  ModelsCheckLive,
  ModelsLedgerLive,
  ModelsLocatorReaderLive,
  ModelsManifestStoreLive
);
