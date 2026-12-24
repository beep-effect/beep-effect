// @vitest-environment node

import { DatasetDigest } from "@beep/rdf/Canonical";
import { Sha256Hex } from "@beep/schema";
import { ContentHash } from "@beep/schema/ContentHash";
import { it } from "@beep/test-runner";
import { assertSchemaArbitraryDecodesToSelf } from "@beep/test-utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { sealC2EvalReport, sealC2EvalReportV1 } from "@/layers/CanaryC2Live";
import { digestOmitting } from "@/schema/Digest";
import { C1EvalReport } from "@/schema/Projection";
import { C2EvalReport, C2EvalReportV1, CrashIdentityWitness, ReasoningWitness } from "@/schema/Reasoning";

const readWitness = Effect.promise(() =>
  Bun.file("../../../goals/semantica-canary/history/c2/full-w1.replay.eval-report.json").text()
);
const C2EvalReportV1Json = S.fromJsonString(C2EvalReportV1);
const decodeV1 = S.decodeEffect(C2EvalReportV1Json);
const C2EvalReportJson = S.fromJsonString(C2EvalReport);
const decodeV2 = S.decodeEffect(C2EvalReportJson);

describe("C2 report sealing", () => {
  it("decodes generated crash identity witnesses to themselves", () => {
    assertSchemaArbitraryDecodesToSelf(CrashIdentityWitness, { runs: 10 });
  });
  it.layer(BunCrypto.layer, { timeout: "30 seconds" })((it) => {
    it.effect("seals a committed C2 witness and rejects a placeholder digest", () =>
      Effect.gen(function* () {
        const json = yield* readWitness;
        const previous = yield* decodeV1(json);
        const incompatible = yield* Effect.exit(decodeV2(json));
        pipe(incompatible, Exit.isFailure, assertTrue);
        const sealed = yield* sealC2EvalReportV1(previous.base, previous.reasoning);

        expect(sealed.reportDigest).toBe(previous.reportDigest);
        const placeholder = yield* Effect.exit(
          C2EvalReportV1.makeEffect({ ...sealed, reportDigest: Sha256Hex.make(Str.repeat(64)("0")) })
        );
        pipe(placeholder, Exit.isFailure, assertTrue);
      })
    );
    it.effect("seals v2 dataset evidence and rejects a placeholder digest", () =>
      Effect.gen(function* () {
        const previous = yield* readWitness.pipe(Effect.flatMap(decodeV1));
        const datasetDigest = DatasetDigest.make(ContentHash.make(`sha256:${Str.repeat(64)("a")}`));
        const provisional = {
          ...previous.base,
          schemaVersion: "c1-eval-report/v2" as const,
          datasetDigest,
          oracleDigest: datasetDigest,
          pinStatus: "pinned" as const,
        };
        const reportDigest = yield* digestOmitting(S.Struct(C1EvalReport.fields), "reportDigest")(provisional);
        const base = yield* C1EvalReport.makeEffect({ ...provisional, reportDigest });
        const crash = yield* CrashIdentityWitness.makeEffect({
          afterRestartDigest: datasetDigest,
          beforeCrashDigest: datasetDigest,
        });
        const reasoning = yield* ReasoningWitness.makeEffect({ ...previous.reasoning, crash });
        const sealed = yield* sealC2EvalReport(base, reasoning);
        expect(sealed.schemaVersion).toBe("c2-eval-report/v2");
        const codec = S.fromJsonString(C2EvalReport);
        const json = yield* S.encodeEffect(codec)(sealed);
        const decoded = yield* S.decodeEffect(codec)(json);
        const resealed = yield* sealC2EvalReport(decoded.base, decoded.reasoning);
        expect(resealed.reportDigest).toBe(sealed.reportDigest);
        const placeholder = yield* Effect.exit(
          C2EvalReport.makeEffect({ ...sealed, reportDigest: Sha256Hex.make(Str.repeat(64)("0")) })
        );
        pipe(placeholder, Exit.isFailure, assertTrue);
      })
    );
  });
});
