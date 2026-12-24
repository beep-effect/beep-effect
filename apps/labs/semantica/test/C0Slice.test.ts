// @vitest-environment node

import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunServices from "@effect/platform-bun/BunServices";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import { RuntimeMode } from "@/runtime/Config";
import { GoldUnavailable, ReportInvalid } from "@/schema/Errors";
import { EvalReport } from "@/schema/Eval";
import { EvalRunTelemetry } from "@/schema/Telemetry";
import { CanaryC0 } from "@/services/CanaryC0";
import { setupF1Slice } from "./helpers/F1Slice";

const isRuntimeMode = S.is(RuntimeMode);

import { it } from "@beep/test-runner";
import { fcRuns, provideScopedLayer } from "@beep/test-utils";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import { CanaryOptions } from "../src/canary/Command.ts";

const BunPlatformLive = Layer.merge(BunServices.layer, BunCrypto.layer);

const EvalReportJson = S.fromJsonString(EvalReport);
const decodeEvalReportJson = S.decodeEffect(EvalReportJson);

const EvalTelemetryJson = S.fromJsonString(EvalRunTelemetry);
const decodeEvalTelemetryJson = S.decodeEffect(EvalTelemetryJson);
describe("C0 F1 live-to-replay slice", () => {
  it.prop(
    "derives execution-mode values from the runtime schema",
    [Arbitrary.schema(RuntimeMode)],
    ([mode]) => assertTrue(isRuntimeMode(mode)),
    { arbitrary: fcRuns(100) }
  );

  it.layer(BunPlatformLive, { timeout: "30 seconds", excludeTestServices: true })((it) => {
    it.effect("runs real F1-only sources without a corpus root and replays to an equal report digest", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { runtime, providerCalls, fixtures, cacheDirectory, goldDirectory, liveOut, replayOut } =
          yield* setupF1Slice();

        yield* Effect.gen(function* () {
          const service = yield* CanaryC0;
          const live = yield* service.run(
            CanaryOptions.make({
              manifest: "fixtures/w1.manifest.json",
              offline: false,
              out: O.some(liveOut),
              paper: O.none(),
              selection: "f1",
            })
          );
          const callsAfterLive = yield* Ref.get(providerCalls);
          const replay = yield* service.run(
            CanaryOptions.make({
              manifest: "fixtures/w1.manifest.json",
              offline: true,
              out: O.some(replayOut),
              paper: O.none(),
              selection: "f1",
            })
          );
          const callsAfterReplay = yield* Ref.get(providerCalls);
          const writtenLive = yield* fs
            .readFileString(path.join(liveOut, "eval-report.json"))
            .pipe(Effect.flatMap(decodeEvalReportJson));
          const writtenReplay = yield* fs
            .readFileString(path.join(replayOut, "eval-report.json"))
            .pipe(Effect.flatMap(decodeEvalReportJson));
          const liveTelemetry = yield* fs
            .readFileString(path.join(liveOut, "eval-telemetry.json"))
            .pipe(Effect.flatMap(decodeEvalTelemetryJson));
          const replayTelemetry = yield* fs
            .readFileString(path.join(replayOut, "eval-telemetry.json"))
            .pipe(Effect.flatMap(decodeEvalTelemetryJson));

          expect(live.reportDigest).toBe(replay.reportDigest);
          expect(
            live.reportDigest,
            "the digest pins the whole F1 eval report, per-document wink pattern claim counts included, so it is re-pinned whenever wink entity output changes; each repeated entity mention is its own claim"
          ).toBe("830e76afdf2c70517d62a839f18e5694d16eaab3364a1144a45141bf948c7ca3");
          expect(writtenLive.reportDigest).toBe(writtenReplay.reportDigest);
          expect(writtenLive.reportDigest).toBe(live.reportDigest);
          expect(live.unexpectedDegraded).toBe(0);
          expect(replay.unexpectedDegraded).toBe(0);
          expect(live.documents).toHaveLength(fixtures.fixtures.length);
          expect(callsAfterLive).toBe(6);
          expect(callsAfterReplay).toBe(callsAfterLive);
          expect(liveTelemetry.mode).toBe("live");
          expect(replayTelemetry.mode).toBe("replay");
          assertNone(liveTelemetry.dependencyBytes);
          assertNone(liveTelemetry.modelBytes);
          for (const outcome of live.documents) {
            if (outcome.origin.kind === "Fixture") {
              const expected = outcome.origin.declared;
              expect(expected.expectation === "parses" ? "parsed" : O.getOrThrow(expected.degradedKind)).toBe(
                outcome.parse
              );
            }
          }

          yield* fs.remove(cacheDirectory, { force: true, recursive: true });
          const replayAfterCacheRemoval = yield* service
            .run(
              CanaryOptions.make({
                manifest: "fixtures/w1.manifest.json",
                offline: true,
                out: O.some(replayOut),
                paper: O.none(),
                selection: "f1",
              })
            )
            .pipe(Effect.flip);
          expect(replayAfterCacheRemoval).toBeInstanceOf(ReportInvalid);

          const goldPath = path.join(goldDirectory, "gold.json");
          yield* fs.remove(goldPath);
          const missingGold = yield* service
            .run(
              CanaryOptions.make({
                manifest: "fixtures/w1.manifest.json",
                offline: true,
                out: O.some(replayOut),
                paper: O.none(),
                selection: "f1",
              })
            )
            .pipe(Effect.flip);
          expect(missingGold).toBeInstanceOf(GoldUnavailable);
          expect(missingGold.message).toContain(goldPath);
        }).pipe(provideScopedLayer(runtime));
      })
    );
  });
});
