/**
 * Record one sanitized successful provider extraction for offline golden replay.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { ANTHROPIC_DEFAULT_MODEL, AnthropicLanguageModelLive } from "@beep/anthropic";
import { $LejeuneBoltWorkbenchId } from "@beep/identity/packages";
import { iri } from "@beep/identity/Registry";
import { TermIri } from "@beep/identity/Term";
import { LangExtractRequest } from "@beep/langextract/Extraction";
import {
  allowRemoteExtractionPolicyLayer,
  LangExtractService,
  layer as LangExtractServiceLive,
} from "@beep/langextract/Service";
import { ExtractionExample, ExtractionExampleItem, ExtractionTarget, TargetAnnotation } from "@beep/langextract/Target";
import { LiteralKit, Sha256HexFromBytes } from "@beep/schema";
import {
  SourceTextDigest,
  SourceTextExtractor,
  SourceTextIdentity,
  SourceTextLocator,
} from "@beep/text/SourceTextIdentity";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  PROVIDER_RECORDING_DOCUMENT_ID,
  ProviderCandidate,
  ProviderCandidateListFromJsonString,
  ProviderRecording,
  ProviderRecordingFromJsonString,
} from "@/domain/Bundle";
import { IsoTimestamp } from "@/domain/Ontology";
import { utf8Bytes } from "@/domain/Utf8";
import { RFQ_A_OUTLOOK_BODY } from "@/fixtures/Sources";
import { verifyProviderRecording } from "@/workflows/ProviderRecording";
import type { ExtractionReading } from "@beep/langextract/Handoff";

const decodeProviderCandidateListFromJsonString = S.decodeEffect(ProviderCandidateListFromJsonString);
const decodeUnknownProviderCandidate = S.decodeUnknownEffect(ProviderCandidate);
const encodeProviderRecordingFromJsonString = S.encodeEffect(ProviderRecordingFromJsonString);
const encodeUnknownProviderCandidateListFromJsonString = S.encodeUnknownEffect(ProviderCandidateListFromJsonString);

const $I = $LejeuneBoltWorkbenchId.create("server/provider-smoke");
const RECORDING_PATH = "src/fixtures/provider-recording.json";
const DEFAULT_REVIEW_RECORDING_PATH = ".beep/lejeune-provider-recording-review.json";
const ProviderKind = LiteralKit(["anthropic"]);
const RecordingMode = LiteralKit(["freeze", "reviewed-refresh"]);
const RecordingTargetKind = LiteralKit(["frozen", "review-candidate"]);

/**
 * Typed failure at the live-provider recording boundary.
 *
 * **Example** (Identify a write-once conflict)
 *
 * ```ts
 * import { ProviderSmokeError } from "../server/provider-smoke"
 *
 * const error = ProviderSmokeError.make({
 *   message: "The frozen recording already exists.",
 *   stage: "preflight"
 * })
 *
 * console.log(error._tag) // ProviderSmokeError
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ProviderSmokeError extends S.TaggedError<ProviderSmokeError, { readonly brand: unique symbol }>(
  $I`ProviderSmokeError`
)(
  "ProviderSmokeError",
  {
    cause: S.optionalKey(S.Defect({ includeStack: true })),
    message: S.NonEmptyString,
    stage: S.NonEmptyString,
  },
  $I.annoteError<ProviderSmokeError>("ProviderSmokeError", {
    title: "LeJeune provider smoke error",
    description: "A typed failure while extracting or atomically writing a sanitized provider recording.",
  })
) {}

class RecordingTarget extends S.Opaque<RecordingTarget, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: RecordingTargetKind,
    mode: RecordingMode,
    path: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("RecordingTarget", {
      description: "A preflighted write-once destination for a frozen recording or review candidate.",
    })
  )
) {}

const providerSmokeError = (stage: string, message: string): ProviderSmokeError =>
  ProviderSmokeError.make({ message, stage });

const providerSmokeErrorWithCause = (stage: string, message: string, cause: unknown): ProviderSmokeError =>
  ProviderSmokeError.make({ cause, message, stage });

const configuredProviderKind = Config.String("LEJEUNE_PROVIDER").pipe(
  Config.withDefault("anthropic"),
  Effect.flatMap(S.decodeUnknownEffect(ProviderKind)),
  Effect.mapError((cause) =>
    providerSmokeErrorWithCause("configuration", "The selected provider is not authorized for this smoke.", cause)
  )
);

const configuredRecordingMode = Config.String("LEJEUNE_RECORDING_MODE").pipe(
  Config.withDefault("freeze"),
  Effect.flatMap(S.decodeUnknownEffect(RecordingMode)),
  Effect.mapError((cause) =>
    providerSmokeErrorWithCause("configuration", "The provider recording mode is invalid.", cause)
  )
);

const makeRequest = Effect.fn("LeJeuneProviderSmoke.request")(function* () {
  const digest = yield* S.decodeEffect(Sha256HexFromBytes)(utf8Bytes(RFQ_A_OUTLOOK_BODY));
  return LangExtractRequest.make({
    source: SourceTextIdentity.make({
      scopeRef: "lejeune-provider-smoke-rfq-a",
      sourceRef: "lejeune-provider-smoke-rfq-a",
      locator: SourceTextLocator.make("rfq-a.txt"),
      sourceDigest: SourceTextDigest.make(`sha256:${digest}`),
      textDigest: SourceTextDigest.make(`sha256:${digest}`),
      extractor: SourceTextExtractor.make({ name: "utf8", version: "1" }),
      normalizationVersion: "raw/1",
    }),
    examples: [
      ExtractionExample.make({
        extractions: [
          ExtractionExampleItem.make({ label: "project", text: "River Pier Retrofit" }),
          ExtractionExampleItem.make({ label: "delivery_date", text: "2026-09-01" }),
          ExtractionExampleItem.make({ label: "finish", text: "plain" }),
        ],
        text: "SYNTHETIC RFQ | Project River Pier Retrofit | Delivery 2026-09-01 | Finish plain",
      }),
    ],
    targets: [
      ExtractionTarget.make({
        kind: "entity",
        name: "project",
        annotates: TargetAnnotation.cases.Mention.make({ class: TermIri.make(iri("lejeune:project")) }),
      }),
      ExtractionTarget.make({
        kind: "attribute",
        name: "delivery_date",
        annotates: TargetAnnotation.cases.Mention.make({ class: TermIri.make(iri("lejeune:delivery_date")) }),
      }),
      ExtractionTarget.make({
        kind: "attribute",
        name: "finish",
        annotates: TargetAnnotation.cases.Mention.make({ class: TermIri.make(iri("lejeune:finish")) }),
      }),
    ],
    text: RFQ_A_OUTLOOK_BODY,
  });
});

const removeOwnedTemporary = Effect.fn("LeJeuneProviderSmoke.removeOwnedTemporary")(function* (temporary: string) {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs
    .exists(temporary)
    .pipe(
      Effect.mapError((cause) =>
        providerSmokeErrorWithCause("cleanup", "Could not inspect the temporary recording.", cause)
      )
    );
  if (exists) {
    yield* fs
      .remove(temporary)
      .pipe(
        Effect.mapError((cause) =>
          providerSmokeErrorWithCause("cleanup", "Could not remove the temporary recording.", cause)
        )
      );
  }
});

const writeRecordingAtomically = Effect.fn("LeJeuneProviderSmoke.writeRecordingAtomically")(function* (
  target: string,
  recordingJson: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const parent = path.dirname(target);
  yield* fs
    .makeDirectory(parent, { recursive: true })
    .pipe(
      Effect.mapError((cause) =>
        providerSmokeErrorWithCause("recording-write", "The recording parent directory could not be created.", cause)
      )
    );
  const targetExists = yield* fs
    .exists(target)
    .pipe(
      Effect.mapError((cause) =>
        providerSmokeErrorWithCause("preflight", "The recording target could not be inspected.", cause)
      )
    );
  if (targetExists) {
    return yield* providerSmokeError("preflight", "The recording target already exists and will not be overwritten.");
  }
  yield* Effect.acquireUseRelease(
    fs
      .makeTempFile({ directory: parent, prefix: `.${path.basename(target)}.`, suffix: ".staging" })
      .pipe(
        Effect.mapError((cause) =>
          providerSmokeErrorWithCause("recording-write", "A temporary recording file could not be allocated.", cause)
        )
      ),
    (temporary) =>
      fs.writeFileString(temporary, `${recordingJson}\n`).pipe(
        Effect.mapError((cause) =>
          providerSmokeErrorWithCause("recording-write", "The temporary recording could not be written.", cause)
        ),
        Effect.andThen(
          fs.exists(target).pipe(
            Effect.mapError((cause) =>
              providerSmokeErrorWithCause("preflight", "The recording target could not be rechecked.", cause)
            ),
            Effect.flatMap((exists) =>
              exists
                ? providerSmokeError(
                    "preflight",
                    "The recording target appeared during publication; no overwrite occurred."
                  )
                : fs
                    .link(temporary, target)
                    .pipe(
                      Effect.mapError((cause) =>
                        providerSmokeErrorWithCause(
                          "recording-write",
                          "The sanitized provider recording could not be published atomically without overwrite.",
                          cause
                        )
                      )
                    )
            )
          )
        )
      ),
    removeOwnedTemporary
  );
});

const prepareRecordingTarget = Effect.fn("LeJeuneProviderSmoke.prepareRecordingTarget")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const mode = yield* configuredRecordingMode;
  const reviewRecordingPath = yield* Config.NonEmptyString("LEJEUNE_REVIEW_RECORDING_OUT").pipe(
    Config.withDefault(DEFAULT_REVIEW_RECORDING_PATH),
    Effect.mapError((cause) =>
      providerSmokeErrorWithCause("configuration", "The review recording output path is invalid.", cause)
    )
  );
  const frozenTarget = path.resolve(RECORDING_PATH);
  const target = RecordingMode.match(mode, {
    freeze: () => frozenTarget,
    "reviewed-refresh": () => path.resolve(reviewRecordingPath),
  });
  if (Str.Equivalence(target, frozenTarget) && Str.Equivalence(mode, "reviewed-refresh")) {
    return yield* providerSmokeError(
      "preflight",
      "Reviewed refresh output must be separate from the checked-in frozen recording."
    );
  }
  const targetExists = yield* fs
    .exists(target)
    .pipe(
      Effect.mapError((cause) =>
        providerSmokeErrorWithCause("preflight", "The recording target could not be inspected.", cause)
      )
    );
  if (targetExists) {
    return yield* providerSmokeError("preflight", "The recording target already exists and will not be overwritten.");
  }
  return RecordingTarget.make({
    kind: RecordingMode.match(mode, {
      freeze: () => RecordingTargetKind.literals[0],
      "reviewed-refresh": () => RecordingTargetKind.literals[1],
    }),
    mode,
    path: target,
  });
});

const recordProviderSmoke = Effect.fn("LeJeuneProviderSmoke.record")(function* (target: RecordingTarget) {
  const service = yield* LangExtractService;
  const provider = yield* configuredProviderKind;
  const model = yield* Config.NonEmptyString("AI_ANTHROPIC_MODEL").pipe(
    Config.withDefault(ANTHROPIC_DEFAULT_MODEL),
    Effect.mapError((cause) =>
      providerSmokeErrorWithCause("configuration", "The provider model configuration is invalid.", cause)
    )
  );
  yield* Effect.annotateCurrentSpan("lejeune.provider", provider);
  yield* Effect.annotateCurrentSpan("lejeune.recording_target", target.kind);
  const request = yield* makeRequest();
  const result = yield* service
    .extract(request)
    .pipe(
      Effect.mapError((cause) =>
        providerSmokeErrorWithCause("provider-extraction", "The selected provider extraction failed.", cause)
      )
    );
  if (A.some(result.handoff.residual, (candidate) => candidate.reason === "unmapped-label")) {
    return yield* providerSmokeError(
      "provider-extraction",
      "The provider returned a candidate outside the authorized label set."
    );
  }
  const groundedExtractions = result.handoff.readings.pipe(
    HashMap.toValues,
    A.flatten,
    A.sort(Order.mapInput(Order.Number, (reading: ExtractionReading) => reading.candidate))
  );
  const candidates = yield* Effect.forEach(
    groundedExtractions,
    (extraction) =>
      decodeUnknownProviderCandidate({ label: extraction.label, text: extraction.text }).pipe(
        Effect.mapError((cause) =>
          providerSmokeErrorWithCause(
            "provider-extraction",
            "The provider returned a candidate outside the authorized label set.",
            cause
          )
        )
      ),
    { concurrency: 1 }
  );
  if (!A.isReadonlyArrayNonEmpty(candidates)) {
    return yield* providerSmokeError(
      "provider-extraction",
      "The selected provider returned no source-grounded candidates for the smoke request."
    );
  }
  const candidateJson = yield* encodeUnknownProviderCandidateListFromJsonString(candidates).pipe(
    Effect.mapError((cause) =>
      providerSmokeErrorWithCause("serialization", "The sanitized provider candidates could not be encoded.", cause)
    )
  );
  const verifiedCandidates = yield* decodeProviderCandidateListFromJsonString(candidateJson).pipe(
    Effect.mapError((cause) =>
      providerSmokeErrorWithCause(
        "provider-extraction",
        "The provider response did not contain the exact required candidate set.",
        cause
      )
    )
  );
  const responseSha256 = yield* S.decodeEffect(Sha256HexFromBytes)(utf8Bytes(candidateJson)).pipe(
    Effect.mapError((cause) =>
      providerSmokeErrorWithCause("hashing", "The sanitized provider candidates could not be hashed.", cause)
    )
  );
  const clockWith1 = yield* Effect.clockWith((clock) => clock.currentTimeMillis);
  const recordedAt = IsoTimestamp.make(DateTime.formatIso(DateTime.makeUnsafe(clockWith1)));
  const recording = ProviderRecording.make({
    candidates: verifiedCandidates,
    documentId: PROVIDER_RECORDING_DOCUMENT_ID,
    model,
    provider,
    recordedAt,
    responseSha256,
  });
  const verifiedRecording = yield* verifyProviderRecording(recording, RFQ_A_OUTLOOK_BODY).pipe(
    Effect.mapError((cause) =>
      providerSmokeErrorWithCause(
        "provider-integrity",
        "The sanitized provider recording failed integrity checks.",
        cause
      )
    )
  );
  const recordingJson = yield* encodeProviderRecordingFromJsonString(verifiedRecording).pipe(
    Effect.mapError((cause) =>
      providerSmokeErrorWithCause("serialization", "The sanitized provider recording could not be encoded.", cause)
    )
  );
  yield* writeRecordingAtomically(target.path, recordingJson);
  yield* Effect.logInfo("Recorded a sanitized provider extraction for offline review.").pipe(
    Effect.annotateLogs({
      "lejeune.candidate_count": A.length(candidates),
      "lejeune.provider": provider,
      "lejeune.recording_mode": target.mode,
    })
  );
});

const LanguageModelLayer = Layer.unwrap(configuredProviderKind.pipe(Effect.as(AnthropicLanguageModelLive)));
const ProviderLayer = LangExtractServiceLive.pipe(
  Layer.provideMerge(Layer.merge(LanguageModelLayer, allowRemoteExtractionPolicyLayer))
);
const RuntimeLayer = Layer.merge(BunServices.layer, BunCrypto.layer);
const AppLayer = ProviderLayer.pipe(Layer.provideMerge(RuntimeLayer));
const main = RuntimeLayer.pipe(
  Layer.build,
  Effect.flatMap((runtimeContext) =>
    prepareRecordingTarget().pipe(
      Effect.provide(runtimeContext),
      Effect.flatMap((target) =>
        Layer.build(AppLayer).pipe(
          Effect.mapError((cause) =>
            providerSmokeErrorWithCause("provider-runtime", "The provider runtime could not be initialized.", cause)
          ),
          Effect.flatMap((context) => recordProviderSmoke(target).pipe(Effect.provide(context)))
        )
      )
    )
  ),
  Effect.scoped
);

if (import.meta.main) {
  BunRuntime.runMain(main);
}
