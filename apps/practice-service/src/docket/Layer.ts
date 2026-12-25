/**
 * Layer wiring of the docket intake pipeline.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { makeAnthropicLanguageModelLiveLayer } from "@beep/anthropic";
import { DocketKgBundleOptions, makePracticeKgMatterLookupLayer } from "@beep/law-practice-server";
import {
  DocketFileStoreOptions,
  DocketGraphConfig,
  DocketJournalingPortsLive,
  DocketMatterLookupPracticeKg,
  DocketMatterLookupUnavailableLive,
  DocketTrackedDatesCsvOptions,
  makeDocketAgentsLayer,
  makeDocketFileJournalLayer,
  makeDocketFileStoreLayer,
  makeDocketGraphLayer,
  makeDocketGraphReadOnlyLayer,
  makeDocketTrackedDatesCsvLayer,
} from "@beep/law-practice-server/DocketIntake";
import {
  DocketIntakeConfig,
  DocketReviewConfig,
  makeDocketIntakeLayer,
} from "@beep/law-practice-use-cases/DocketIntake";
import { M365, M365AppOnlyConfigInput } from "@beep/m365";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import { seedCursor } from "./Cycle.ts";
import { DocketDryRunPortsLive } from "./DryRun.ts";
import type { DocketMatterLookup } from "@beep/law-practice-use-cases/DocketIntake";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type { DocketIntakeAppConfig } from "./Config.ts";

type IntakeOptions = {
  readonly config: DocketIntakeAppConfig;
  readonly initialSince: string;
};

const graphConfig = (options: IntakeOptions) =>
  DocketGraphConfig.make({
    initialSince: options.initialSince,
    mailbox: options.config.mailbox,
    timeZone: options.config.timeZone,
  });

const unavailableMatterLookup = (reason: "not-set" | "unreadable") =>
  Layer.merge(
    DocketMatterLookupUnavailableLive,
    Layer.effectDiscard(Effect.logWarning("docket intake runs without the matter lookup", { knowledgeBundle: reason }))
  );

/**
 * The matter lookup over the practice knowledge bundle, or the lookup that
 * answers "unavailable".
 *
 * **Details**
 *
 * A bundle that is not set, is missing or cannot be read never stops docket
 * intake: one warning is logged and every item is entered without its matter.
 *
 * **Example** (Go on without a bundle)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import * as O from "effect/Option"
 * import { makeMatterLookupLayer } from "@/docket/Layer"
 *
 * console.log(Layer.isLayer(makeMatterLookupLayer(O.none()))) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeMatterLookupLayer = (
  bundleDirectory: O.Option<string>
): Layer.Layer<DocketMatterLookup, never, FileSystem.FileSystem | Path.Path> =>
  O.match(bundleDirectory, {
    onNone: () => unavailableMatterLookup("not-set"),
    onSome: (bundleDir) =>
      DocketMatterLookupPracticeKg.pipe(
        Layer.provide(makePracticeKgMatterLookupLayer(DocketKgBundleOptions.make({ bundleDir }))),
        Layer.catch(() => unavailableMatterLookup("unreadable"))
      ),
  });

const trackedDatesLayer = (config: DocketIntakeAppConfig) =>
  O.match(config.docketSheetCsv, {
    onNone: () => Layer.empty,
    onSome: (path) => makeDocketTrackedDatesCsvLayer(DocketTrackedDatesCsvOptions.make({ path })),
  });

const pipelineOver = <ROut, E, R>(config: DocketIntakeAppConfig, ports: Layer.Layer<ROut, E, R>) =>
  makeDocketIntakeLayer(
    DocketIntakeConfig.make({
      mailbox: config.mailbox,
      review: DocketReviewConfig.make({
        acceptThreshold: config.reviewAcceptThreshold,
        maxRounds: config.reviewMaxRounds,
      }),
      reviewNegatives: config.reviewNegatives,
    })
  ).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        ports,
        makeDocketAgentsLayer().pipe(Layer.provide(makeAnthropicLanguageModelLiveLayer({ temperature: 0 }))),
        makeMatterLookupLayer(config.kgBundleDirectory),
        trackedDatesLayer(config)
      )
    ),
    Layer.provide(BunCrypto.layer)
  );

/**
 * The store and the write journal in the state directory, with the start time
 * of a first run saved.
 *
 * **Details**
 *
 * The live pipeline asks the mailbox only after this layer is built. A first
 * start that then fails there has saved its start time, so a later start reads
 * the mail that arrived in between.
 *
 * **Example** (Reference the layer builder)
 *
 * ```ts
 * import { makeDocketStateLayer } from "@/docket/Layer"
 *
 * console.log(makeDocketStateLayer.length) // 1
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeDocketStateLayer = (options: IntakeOptions) => {
  const storeOptions = DocketFileStoreOptions.make({ directory: options.config.stateDirectory });
  return Layer.effectDiscard(seedCursor(options.initialSince)).pipe(
    Layer.provideMerge(makeDocketFileJournalLayer(storeOptions)),
    Layer.provideMerge(makeDocketFileStoreLayer(storeOptions))
  );
};

/**
 * The pipeline, its store, its write journal and its model check, over the
 * mailbox and the agents in the settings.
 *
 * **Gotchas**
 *
 * Every calendar create and message mark is journaled. The state directory is
 * locked for as long as the layer lives, so building it in a second process on
 * the same directory fails with the cause `state-locked`.
 *
 * **Example** (Reference the layer builder)
 *
 * ```ts
 * import { makeDocketIntakeAppLayer } from "@/docket/Layer"
 *
 * console.log(makeDocketIntakeAppLayer.length) // 1
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeDocketIntakeAppLayer = (options: IntakeOptions) => {
  const graph = makeDocketGraphLayer(graphConfig(options)).pipe(
    Layer.provide(M365.makeAppOnlyLiveLayer(M365AppOnlyConfigInput.make(options.config.appOnly)))
  );
  return pipelineOver(
    options.config,
    DocketJournalingPortsLive.pipe(Layer.provide(graph), Layer.provideMerge(makeDocketStateLayer(options)))
  );
};

/**
 * The pipeline over ports that record instead of writing, with a throwaway
 * store in `directory`.
 *
 * **Details**
 *
 * It uses the same agents as the live pipeline, so a dry run reads a message
 * the way the next poll does.
 *
 * **Example** (Reference the layer builder)
 *
 * ```ts
 * import { makeDocketDryRunAppLayer } from "@/docket/Layer"
 *
 * console.log(makeDocketDryRunAppLayer.length) // 1
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeDocketDryRunAppLayer = (options: IntakeOptions & { readonly directory: string }) => {
  const graph = makeDocketGraphReadOnlyLayer(graphConfig(options)).pipe(
    Layer.provide(M365.makeAppOnlyLiveLayer(M365AppOnlyConfigInput.make(options.config.appOnly)))
  );
  return pipelineOver(
    options.config,
    Layer.merge(
      DocketDryRunPortsLive.pipe(Layer.provide(graph)),
      makeDocketFileStoreLayer(DocketFileStoreOptions.make({ directory: options.directory }))
    )
  );
};
