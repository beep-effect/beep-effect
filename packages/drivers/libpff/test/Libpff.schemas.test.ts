import { SourceArtifact } from "@beep/file-processing/Artifact";
import { ExportArchiveOperation } from "@beep/file-processing/Operation";
import { LibpffError, PffexportEngineConfig, PffexportMessageRecord } from "@beep/libpff";
import { LibpffErrorOptions } from "@beep/libpff/Libpff.errors";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const SourceArtifactArbitrary = Arbitrary.schema(SourceArtifact);
const ExportArchiveOperationArbitrary = Arbitrary.schema(ExportArchiveOperation);
const PffexportEngineConfigArbitrary = Arbitrary.schema(PffexportEngineConfig);
const LibpffErrorArbitrary = Arbitrary.schema(LibpffError);
const PffexportMessageRecordArbitrary = Arbitrary.schema(PffexportMessageRecord);
const encodeSourceArtifact = S.encodeEffect(SourceArtifact);
const decodeSourceArtifact = S.decodeUnknownEffect(SourceArtifact);
const encodeExportArchiveOperation = S.encodeEffect(ExportArchiveOperation);
const decodeExportArchiveOperation = S.decodeUnknownEffect(ExportArchiveOperation);
const encodePffexportEngineConfig = S.encodeEffect(PffexportEngineConfig);
const decodePffexportEngineConfig = S.decodeUnknownEffect(PffexportEngineConfig);
const encodeLibpffError = S.encodeEffect(LibpffError);
const decodeLibpffError = S.decodeUnknownEffect(LibpffError);
const encodePffexportMessageRecord = S.encodeEffect(PffexportMessageRecord);
const decodePffexportMessageRecord = S.decodeUnknownEffect(PffexportMessageRecord);

describe("@beep/libpff", () => {
  it.effect.prop(
    "round-trips schema-derived archive operation data through file-processing schemas",
    [SourceArtifactArbitrary, ExportArchiveOperationArbitrary],
    Effect.fnUntraced(function* ([sourceArtifact, exportOperation]) {
      const encodedSourceArtifact = yield* encodeSourceArtifact(sourceArtifact);
      const decodedSourceArtifact = yield* decodeSourceArtifact(encodedSourceArtifact);
      const encodedSourceArtifact1 = yield* encodeSourceArtifact(decodedSourceArtifact);
      expect(encodedSourceArtifact1).toEqual(encodedSourceArtifact);

      const encodedExportOperation = yield* encodeExportArchiveOperation(exportOperation);
      const decodedExportOperation = yield* decodeExportArchiveOperation(encodedExportOperation);
      const encodedExportArchiveOperation = yield* encodeExportArchiveOperation(decodedExportOperation);
      expect(encodedExportArchiveOperation).toEqual(encodedExportOperation);
    }),
    { arbitrary: fcRuns(25) }
  );

  it.effect.prop(
    "round-trips libpff-owned schema-derived data through encoded shapes",
    [PffexportEngineConfigArbitrary, LibpffErrorArbitrary, PffexportMessageRecordArbitrary],
    Effect.fnUntraced(function* ([config, error, record]) {
      const encodedConfig = yield* encodePffexportEngineConfig(config);
      const decodedConfig = yield* decodePffexportEngineConfig(encodedConfig);
      const encodedPffexportEngineConfig = yield* encodePffexportEngineConfig(decodedConfig);
      expect(encodedPffexportEngineConfig).toEqual(encodedConfig);

      const encodedError = yield* encodeLibpffError(error);
      const decodedError = yield* decodeLibpffError(encodedError);
      const encodedLibpffError = yield* encodeLibpffError(decodedError);
      expect(encodedLibpffError).toEqual(encodedError);

      const encodedRecord = yield* encodePffexportMessageRecord(record);
      const decodedRecord = yield* decodePffexportMessageRecord(encodedRecord);
      const encodedPffexportMessageRecord = yield* encodePffexportMessageRecord(decodedRecord);
      expect(encodedPffexportMessageRecord).toEqual(encodedRecord);
    }),
    { arbitrary: fcRuns(25) }
  );

  it.effect(
    "preserves encoded libpff shapes for schema-owned defaults and option fields",
    Effect.fnUntraced(function* () {
      const config = PffexportEngineConfig.make({ exportRoot: "/tmp/pst-out" });
      const errorWithoutContext = LibpffError.fromReason("timeout");
      const errorWithContext = LibpffError.fromReason(
        "process",
        LibpffErrorOptions.make({
          cause: "pffexport failed",
          exitCode: S.Natural.make(2),
        })
      );

      const encodedPffexportEngineConfig2 = yield* encodePffexportEngineConfig(config);
      expect(encodedPffexportEngineConfig2).toStrictEqual({
        existingExportPolicy: "fail",
        exportFormat: "text",
        exportMode: "items",
        exportRoot: "/tmp/pst-out",
        pffexportPath: "pffexport",
        systemdRunPath: "systemd-run",
      });
      const encodedLibpffError3 = yield* encodeLibpffError(errorWithoutContext);
      expect(encodedLibpffError3).toStrictEqual({
        _tag: "LibpffError",
        reason: "timeout",
      });
      const encodedLibpffError4 = yield* encodeLibpffError(errorWithContext);
      expect(encodedLibpffError4).toStrictEqual({
        _tag: "LibpffError",
        cause: "pffexport failed",
        exitCode: 2,
        reason: "process",
      });
    })
  );
});
