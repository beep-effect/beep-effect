import { Sha256Hex } from "@beep/schema";
import { UnitInterval } from "@beep/schema/UnitInterval";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as A from "effect/Array";
import * as LanguageModel from "effect/ai/LanguageModel";
import * as Response from "effect/ai/Response";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { CorpusManifest } from "@/corpus/Manifest";
import { CorpusManifestBuilderLive } from "@/corpus/ManifestBuilder";
import { F1CatalogLive, F1Index } from "@/fixtures/F1";
import { CanaryC0WithGoldSourceLive } from "@/layers/CanaryC0Live";
import { CanonicalizerLive } from "@/layers/CanonicalizerLive";
import { ChunkerLive } from "@/layers/ChunkerLive";
import { DocumentSourceLive } from "@/layers/DocumentSourceLive";
import { ParserLive } from "@/layers/ParserLive";
import { ProviderCacheLive } from "@/layers/ProviderCacheLive";
import { LabConfig, LabConfigValue } from "@/runtime/Config";
import { GoldFile, GoldRef, GoldSubset } from "@/schema/Gold";
import { ModelIdentity } from "@/schema/Model";
import { GoldSource } from "@/services/GoldSource";

const BunPlatformLive = Layer.merge(BunServices.layer, BunCrypto.layer);

const PosInt = S.Int.check(S.isGreaterThan(0, { message: "Expected a positive integer" }));

const ManifestJson = S.fromJsonString(CorpusManifest);
const decodeManifestJson = S.decodeEffect(ManifestJson);

const F1IndexJson = S.fromJsonString(F1Index);
const decodeF1IndexJson = S.decodeEffect(F1IndexJson);

const GoldRefJson = S.fromJsonString(GoldRef, { space: 2 });
const encodeGoldRefJson = S.encodeEffect(GoldRefJson);

/**
 * Builds an isolated F1 runtime with a stub language model and scoped cache, ledger and output paths.
 *
 * **Example** (Select the replay output directory)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { setupF1Slice } from "./F1Slice"
 *
 * const output = setupF1Slice().pipe(Effect.map(({ replayOut }) => replayOut))
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const setupF1Slice = Effect.fn("test.setupF1Slice")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temp = yield* fs.makeTempDirectoryScoped({ prefix: "semantica-c0-slice-" });
  const goldDirectory = path.join(temp, "gold");
  const cacheDirectory = path.join(temp, "provider-cache");
  const ledgerRoot = path.join(temp, "ledger");
  const liveOut = path.join(temp, "live-out");
  const replayOut = path.join(temp, "replay-out");
  const manifest = yield* fs.readFileString("fixtures/w1.manifest.json").pipe(Effect.flatMap(decodeManifestJson));
  const fixtures = yield* fs.readFileString("fixtures/f1/index.json").pipe(Effect.flatMap(decodeF1IndexJson));
  const goldIds = A.map(A.take(manifest.rows, 10), (row) => row.id);
  const proposer = ModelIdentity.make({
    artifactHash: Sha256Hex.make(Str.repeat(64)("8")),
    name: "stub-gold-20260826",
    provider: "xai",
    revision: "stub-gold-20260826",
    taskType: "gold-proposal",
  });
  const gold = GoldRef.make({
    digest: Sha256Hex.make(Str.repeat(64)("9")),
    proposer,
    spotCheckedFraction: UnitInterval.make(0),
    subsets: GoldSubset.make({
      entity: A.take(goldIds, 5),
      relation: A.take(goldIds, 3),
      structure: goldIds,
    }),
    version: "gold/v1",
  });
  const goldPaper = A.getUnsafe(goldIds, 0);
  const goldFiles = [
    GoldFile.make({ labels: [], paperId: goldPaper, proposer, subset: "structure", version: "gold/v1" }),
    GoldFile.make({ labels: [], paperId: goldPaper, proposer, subset: "entity", version: "gold/v1" }),
    GoldFile.make({ labels: [], paperId: goldPaper, proposer, subset: "relation", version: "gold/v1" }),
  ];
  yield* fs.makeDirectory(goldDirectory, { recursive: true });
  yield* fs.writeFileString(path.join(goldDirectory, "gold.json"), `${yield* encodeGoldRefJson(gold)}\n`);

  const config = Layer.succeed(
    LabConfig,
    LabConfig.of(
      LabConfigValue.make({
        corpusRoot: O.none(),
        embeddingDimension: PosInt.make(1536),
        embeddingModel: "text-embedding-3-small",
        embeddingRevision: "text-embedding-3-small@2024-01-25",
        extractionTimeout: Duration.minutes(15),
        extractorModel: "stub-extractor-20260826",
        goldDirectory,
        goldGenerationTimeout: Duration.minutes(45),
        ledgerRoot,
        mode: "live",
        offline: false,
        projectionTimeout: Duration.seconds(30),
        providerCacheDirectory: cacheDirectory,
      })
    )
  );
  const manifestBuilder = CorpusManifestBuilderLive.pipe(Layer.provide(config), Layer.provide(BunPlatformLive));
  const fixtureCatalog = F1CatalogLive.pipe(Layer.provide(BunPlatformLive));
  const documentSource = DocumentSourceLive.pipe(Layer.provide(config), Layer.provide(BunPlatformLive));
  const canonicalizer = CanonicalizerLive.pipe(Layer.provide(BunPlatformLive));
  const chunker = ChunkerLive.pipe(Layer.provide(canonicalizer), Layer.provide(BunPlatformLive));
  const providerCache = ProviderCacheLive.pipe(Layer.provide(config), Layer.provide(BunPlatformLive));
  const providerCalls = yield* Ref.make(0);
  const hostedProvider = Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: () =>
        Ref.update(providerCalls, (count) => count + 1).pipe(
          Effect.as([Response.makePart("text", { text: '{"extractions":[]}' })])
        ),
      streamText: () => Stream.empty,
    })
  );
  const goldSourceLayer = (_directory: string) =>
    Layer.succeed(GoldSource, GoldSource.of({ load: Effect.fn("GoldSource.slice")(() => Effect.succeed(goldFiles)) }));
  const dependencies = Layer.mergeAll(
    BunPlatformLive,
    canonicalizer,
    chunker,
    config,
    documentSource,
    fixtureCatalog,
    manifestBuilder,
    ParserLive,
    providerCache
  );
  const canary = CanaryC0WithGoldSourceLive({ goldSourceLayer, hostedProvider }).pipe(Layer.provide(dependencies));
  const runtime = Layer.merge(dependencies, canary);

  return { runtime, providerCalls, fixtures, cacheDirectory, goldDirectory, liveOut, replayOut };
});
