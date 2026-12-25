import {
  ArchiveLedgerRecord,
  ArchiveVerificationRecord,
  CollectorManifestRecord,
  decodeArchiveLedgerRecordJson,
  decodeCollectorManifestRecordJson,
  decodeCorpusProvenanceRecordJson,
  decodeRestorationAcceptanceRecordJson,
  decodeTransformationLedgerRecordJson,
  encodeArchiveLedgerRecordJson,
  encodeArchiveVerificationRecordJson,
  encodeCorpusProvenanceRecordJson,
  encodeRestorationAcceptanceRecordJson,
  encodeTransformationLedgerRecordJson,
  MailFailureCause,
  TransformationLedgerRecord,
} from "@beep/corpus-restore";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const decodeArchiveVerificationRecordJson = S.decodeEffect(S.fromJsonString(ArchiveVerificationRecord));
const encodeCollectorManifestRecordJson = S.encodeEffect(S.fromJsonString(CollectorManifestRecord));

const archiveLines = [
  '{"approved":true,"approvedCeilingBytes":1000,"availableBytes":5000,"directoryCount":1,"fileCount":2,"minimumFreeAfterBytes":10,"recordedAt":"2026-01-02T03:04:05.000Z","recordType":"archive-preflight","requiredBytes":84,"runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1"}',
  '{"approved":true,"category":"missing-recycle-payload","count":1,"recordedAt":"2026-01-02T03:04:05.000Z","recordType":"inherited-loss","runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1"}',
  '{"destinationRelativePath":"source-tree","objectId":"object-directory","objectKind":"directory","recordedAt":"2026-01-02T03:04:05.000Z","recordType":"archive-directory-pass","runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1","sourceLabel":"source-tree","sourceRelativePath":"."}',
  '{"attemptId":"attempt-1","destinationRelativePath":"source-tree/a.bin","objectId":"object-file","postCopySource":{"mtimeMillis":1767323000001,"sizeBytes":43},"preCopySource":{"mtimeMillis":1767323000000,"sizeBytes":42},"recordedAt":"2026-01-02T03:04:05.000Z","recordType":"archive-changed-during-copy","runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1","sourceLabel":"source-tree","sourceRelativePath":"a.bin"}',
  '{"attemptId":"attempt-2","destinationRelativePath":"source-tree/a.bin","objectId":"object-file","objectKind":"file","postCopySource":{"mtimeMillis":1767323000000,"sizeBytes":42},"preCopySource":{"mtimeMillis":1767323000000,"sizeBytes":42},"recordedAt":"2026-01-02T03:04:05.000Z","recordType":"archive-file-pass","resumedBytes":0,"runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","sizeBytes":42,"sourceLabel":"source-tree","sourceRelativePath":"a.bin"}',
  '{"attemptId":"attempt-3","destinationRelativePath":"root-archive/archive.zip","objectId":"object-root-archive","objectKind":"root-archive","postCopySource":{"mtimeMillis":1767323000000,"sizeBytes":42},"preCopySource":{"mtimeMillis":1767323000000,"sizeBytes":42},"recordedAt":"2026-01-02T03:04:05.000Z","recordType":"archive-file-pass","resumedBytes":21,"runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","sizeBytes":42,"sourceLabel":"root-archive","sourceRelativePath":"archive.zip"}',
  '{"approved":false,"failureKind":"unreadable","message":"Synthetic source is unreadable.","objectId":"object-unreadable","recordedAt":"2026-01-02T03:04:05.000Z","recordType":"archive-failure","runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1","sourceLabel":"source-tree","sourceRelativePath":"b.bin"}',
  '{"manifestSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordCount":7,"recordedAt":"2026-01-02T03:04:05.000Z","recordType":"archive-manifest-seal","runId":"synthetic-restoration:1767323045000:0","schemaVersion":"oppold-corpus-restoration/v1"}',
];

const transformationLines = [
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","expectedCount":1,"family":"mail","mailScope":"full","maxTotalElapsedMillis":60000,"maxTotalOutputBytes":1048576,"policySha256":"1111111111111111111111111111111111111111111111111111111111111111","recordType":"family-run-start"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","expectedCount":3,"family":"recycle","maxTotalElapsedMillis":60000,"maxTotalOutputBytes":1048576,"policySha256":"2222222222222222222222222222222222222222222222222222222222222222","recordType":"family-run-start"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"mail-attempt-1","family":"mail","inputBytes":42,"mailScope":"full","recordType":"family-attempt-start","retryOrdinal":0,"sourceId":"mail-store-1","sourceSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"mail-attempt-1","disposition":"retained-for-retry","family":"mail","mailScope":"full","recordType":"family-attempt-interrupted","retainedOutputBytes":5,"retainedOutputRelativePath":"output/mail/full/mail-attempt-1","retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","retryOrdinal":0,"sourceId":"mail-store-1"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"mail-attempt-2","childRelativePath":"output/mail/full/mail-attempt-2/message.txt","engineReported":true,"family":"mail","mailScope":"full","recordType":"mail-child-pass","sha256":"3333333333333333333333333333333333333333333333333333333333333333","sizeBytes":12,"sourceObjectId":"mail-store-1"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"mail-attempt-2","family":"mail","mailScope":"full","message":"Synthetic engine warning.","objectId":"mail-store-1","recordType":"mail-warning"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"mail-attempt-2","detectedExtension":"pdf","derivedSha256":"4444444444444444444444444444444444444444444444444444444444444444","derivedRelativePath":"output/mail/full/mail-attempt-2/attachment.pdf","derivedSizeBytes":9,"family":"mail","mailScope":"full","originalRelativePath":"output/mail/full/mail-attempt-2/attachment.dat","recordType":"attachment-type-repair","repairStatus":"repaired","sourceObjectId":"mail-store-1"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"mail-attempt-2","detectedExtension":"unknown","derivedRelativePath":"output/mail/full/mail-attempt-2/other.dat","family":"mail","mailScope":"full","originalRelativePath":"output/mail/full/mail-attempt-2/other.dat","recordType":"attachment-type-repair","repairStatus":"unsupported","sourceObjectId":"mail-store-1"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","accountedChildCount":1,"attemptId":"mail-attempt-2","childCount":1,"elapsedMillis":20,"family":"mail","inputBytes":42,"mailScope":"full","objectId":"mail-store-1","outputBytes":21,"postProcessSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","recordType":"mail-store-pass","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","warningCount":1}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":true,"attemptId":"mail-attempt-3","disposition":"defer","exceptionKind":"unsupported-family","family":"mail","mailScope":"full","message":"Synthetic store family is deferred.","objectId":"mail-store-3","recordType":"mail-store-exception","retainedOutputBytes":0,"retainedOutputSha256":"0000000000000000000000000000000000000000000000000000000000000000","sourceFamily":"msg"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":false,"attemptId":"mail-attempt-2","exceptionKind":"engine-failure","failureCause":{"_tag":"AttachmentRepairElapsedBudget","attemptElapsedMillis":11,"familyElapsedMillis":12,"maxElapsedMillis":10,"maxTotalElapsedMillis":60000},"family":"mail","mailScope":"full","message":"Synthetic mail attempt failed.","objectId":"mail-store-2","recordType":"mail-store-exception","retainedOutputBytes":5,"retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","sourceFamily":"pst"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":false,"attemptId":"mail-attempt-2","exceptionKind":"engine-failure","failureCause":{"_tag":"TikaSecondPassFailure","emptyOutput":true,"exitCode":1,"truncated":false},"family":"mail","mailScope":"full","message":"Synthetic mail attempt failed.","objectId":"mail-store-2","recordType":"mail-store-exception","retainedOutputBytes":5,"retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","sourceFamily":"pst"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":false,"attemptId":"mail-attempt-2","exceptionKind":"engine-failure","failureCause":{"_tag":"FileProcessingOperationError","reason":"file-extraction-failed"},"family":"mail","mailScope":"full","message":"Synthetic mail attempt failed.","objectId":"mail-store-2","recordType":"mail-store-exception","retainedOutputBytes":5,"retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","sourceFamily":"pst"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":false,"attemptId":"mail-attempt-2","exceptionKind":"engine-failure","failureCause":{"_tag":"CaptureCommandTimedOutError"},"family":"mail","mailScope":"full","message":"Synthetic mail attempt failed.","objectId":"mail-store-2","recordType":"mail-store-exception","retainedOutputBytes":5,"retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","sourceFamily":"pst"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":false,"attemptId":"mail-attempt-2","exceptionKind":"engine-failure","failureCause":{"_tag":"CapturePipeWedgedError"},"family":"mail","mailScope":"full","message":"Synthetic mail attempt failed.","objectId":"mail-store-2","recordType":"mail-store-exception","retainedOutputBytes":5,"retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","sourceFamily":"pst"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":false,"attemptId":"mail-attempt-2","exceptionKind":"engine-failure","failureCause":{"_tag":"CorpusCommandError"},"family":"mail","mailScope":"full","message":"Synthetic mail attempt failed.","objectId":"mail-store-2","recordType":"mail-store-exception","retainedOutputBytes":5,"retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","sourceFamily":"pst"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":false,"attemptId":"mail-attempt-2","exceptionKind":"engine-failure","failureCause":{"_tag":"Unknown"},"family":"mail","mailScope":"full","message":"Synthetic mail attempt failed.","objectId":"mail-store-2","recordType":"mail-store-exception","retainedOutputBytes":5,"retainedOutputSha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","sourceFamily":"pst"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","count":1,"family":"recycle","joinClass":"valid-pair","recordType":"recycle-join","sourceObjectIds":["metadata-1","content-1"],"surfaceId":"surface-a"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"recycle-attempt-1","contentObjectId":"content-1","digest":"5555555555555555555555555555555555555555555555555555555555555555","family":"recycle","metadataObjectId":"metadata-1","originalPath":"C:\\\\Recovered\\\\Case.txt","recordType":"recycle-mapping","restoredRelativePath":"output/recycle/full/surface-a/Case.txt","surfaceId":"surface-a"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","attemptId":"word-attempt-1","convertedSha256":"6666666666666666666666666666666666666666666666666666666666666666","engineVersion":"LibreOffice synthetic 1.0","family":"legacy-word","normalizedTextSha256":"7777777777777777777777777777777777777777777777777777777777777777","originalSha256":"8888888888888888888888888888888888888888888888888888888888888888","postProcessOriginalSha256":"8888888888888888888888888888888888888888888888888888888888888888","pageCountDelta":0,"recordType":"legacy-word-pass","visualRmse":0.25}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","approved":true,"attemptId":"word-attempt-2","exceptionKind":"not-binary-word","family":"legacy-word","message":"Synthetic file is not a binary Word document.","originalSha256":"9999999999999999999999999999999999999999999999999999999999999999","recordType":"legacy-word-exception"}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","elapsedMillis":20,"exceptionCount":0,"family":"mail","inputBytes":42,"mailScope":"full","maxTotalElapsedMillis":60000,"maxTotalOutputBytes":1048576,"outputTreeSha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","outputBytes":21,"passCount":1,"recordType":"family-run-summary","sourceCount":1,"unapprovedCount":0}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","evidenceSha256":"1111111111111111111111111111111111111111111111111111111111111111","expectedCount":1,"family":"mail","mailScope":"full","maxTotalElapsedMillis":60000,"maxTotalOutputBytes":1048576,"outputTreeSha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","recordType":"family-acceptance-pass","terminalCount":1,"unapprovedCount":0}',
  '{"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","evidenceSha256":"2222222222222222222222222222222222222222222222222222222222222222","expectedCount":3,"family":"recycle","maxTotalElapsedMillis":60000,"maxTotalOutputBytes":1048576,"message":"Synthetic denominator is incomplete.","outputTreeSha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","recordType":"family-acceptance-failure","terminalCount":2,"unapprovedCount":1}',
];

const acceptanceLines = [
  '{"evidenceSha256":"1111111111111111111111111111111111111111111111111111111111111111","elapsedMillis":20,"exceptionCount":0,"expectedTerminalCount":1,"family":"preservation","inputBytes":42,"outputBytes":21,"outputTreeSha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","passCount":1,"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","sourceCount":1,"status":"pass","terminalCount":1,"unapprovedCount":0}',
  '{"evidenceSha256":"1111111111111111111111111111111111111111111111111111111111111111","elapsedMillis":20,"exceptionCount":0,"expectedTerminalCount":1,"family":"mail","inputBytes":42,"mailScope":"full","outputBytes":21,"outputTreeSha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","passCount":1,"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","sourceCount":1,"status":"pass","terminalCount":1,"transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","unapprovedCount":0}',
  '{"evidenceSha256":"1111111111111111111111111111111111111111111111111111111111111111","elapsedMillis":20,"exceptionCount":0,"expectedTerminalCount":1,"family":"recycle","inputBytes":42,"outputBytes":21,"outputTreeSha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","passCount":1,"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","sourceCount":1,"status":"pass","terminalCount":1,"transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","unapprovedCount":0}',
  '{"evidenceSha256":"1111111111111111111111111111111111111111111111111111111111111111","elapsedMillis":20,"exceptionCount":0,"expectedTerminalCount":1,"family":"legacy-word","inputBytes":42,"outputBytes":21,"outputTreeSha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff","passCount":1,"preservationRunId":"synthetic-restoration:1767323045000:0","preservationSealSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","recordedAt":"2026-01-02T03:04:05.000Z","runLabel":"synthetic-restoration","schemaVersion":"oppold-corpus-restoration/v1","sourceCount":1,"status":"pass","terminalCount":1,"transformationRunId":"transformation:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","unapprovedCount":0}',
];

const verificationLines = [
  '{"destinationRelativePath":"source-tree/a.bin","objectId":"object-file","recordType":"verification-pass","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","sizeBytes":42}',
  '{"failureKind":"digest-mismatch","message":"Terminal destination bytes do not match PASS.","objectId":"object-file","recordType":"verification-failure"}',
];

const provenanceLines = [
  '{"destPath":"/synthetic/corpus/raw/synthetic-restoration/a.bin","mtimeEpoch":1767323000,"mtimeIso":"2026-01-02T03:04:05.000Z","originPath":"/synthetic/source/a.bin","relativePath":"synthetic-restoration/a.bin","salvagedAt":"2026-01-02T03:04:05.000Z","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","sizeBytes":42,"sourceLabel":"synthetic-restoration"}',
  '{"copyMode":"copied","destPath":"/synthetic/corpus/raw/synthetic-restoration/a.bin","mtimeEpoch":1767323000,"mtimeIso":"2026-01-02T03:04:05.000Z","originPath":"/synthetic/source/a.bin","relativePath":"synthetic-restoration/a.bin","salvagedAt":"2026-01-02T03:04:05.000Z","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","sizeBytes":42,"sourceLabel":"synthetic-restoration"}',
  '{"copyMode":"provenance-only","dedupeOfPath":"/synthetic/corpus/raw/synthetic-restoration/b.bin","destPath":"/synthetic/corpus/raw/synthetic-restoration/a.bin","mtimeEpoch":1767323000,"mtimeIso":"2026-01-02T03:04:05.000Z","originPath":"/synthetic/source/a.bin","relativePath":"synthetic-restoration/a.bin","salvagedAt":"2026-01-02T03:04:05.000Z","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","sizeBytes":42,"sourceLabel":"synthetic-restoration"}',
];

const collectorLines = [
  '{"dst":"F:\\\\salvage\\\\a.bin","size":42,"src":"C:\\\\source\\\\a.bin","status":"copied"}',
  '{"dst":"F:\\\\salvage\\\\b.bin","size":0,"src":"C:\\\\source\\\\b.bin","status":"resumed"}',
  '{"reason":"source unreadable","src":"C:\\\\source\\\\c.bin","status":"error"}',
  '{"src":"C:\\\\source\\\\d.bin","status":"excluded-secret"}',
];

const rewriteLedger = Effect.fnUntraced(function* <Row, DecodeError, EncodeError>(
  lines: ReadonlyArray<string>,
  decode: (line: string) => Effect.Effect<Row, DecodeError>,
  encode: (row: Row) => Effect.Effect<string, EncodeError>
) {
  const rows = yield* Effect.forEach(lines, decode, { concurrency: 1 });
  const rewritten = yield* Effect.forEach(rows, encode, { concurrency: 1 });
  expect(rewritten).toEqual(lines);
  return rows;
});

const refuseNextSchemaVersion = Effect.fnUntraced(function* <Row, DecodeError>(
  lines: ReadonlyArray<string>,
  decode: (line: string) => Effect.Effect<Row, DecodeError>
) {
  const refusals = yield* Effect.forEach(
    lines,
    (line) =>
      decode(Str.replace("oppold-corpus-restoration/v1", "oppold-corpus-restoration/v2")(line)).pipe(Effect.flip),
    { concurrency: 1 }
  );
  expect(refusals).toHaveLength(lines.length);
});

const expectEveryCase = (observed: ReadonlyArray<string>, cases: Readonly<Record<string, unknown>>): void => {
  expect(HashSet.fromIterable(observed)).toEqual(HashSet.fromIterable(R.keys(cases)));
};

describe("restoration ledger format", () => {
  it.effect("reads and rewrites every archive ledger row byte for byte", () =>
    Effect.gen(function* () {
      const rows = yield* rewriteLedger(archiveLines, decodeArchiveLedgerRecordJson, encodeArchiveLedgerRecordJson);
      expectEveryCase(
        A.map(rows, (row) => row.recordType),
        ArchiveLedgerRecord.cases
      );
      yield* refuseNextSchemaVersion(archiveLines, decodeArchiveLedgerRecordJson);
    })
  );

  it.effect("reads and rewrites every transformation ledger row byte for byte", () =>
    Effect.gen(function* () {
      const rows = yield* rewriteLedger(
        transformationLines,
        decodeTransformationLedgerRecordJson,
        encodeTransformationLedgerRecordJson
      );
      expectEveryCase(
        A.map(rows, (row) => row.recordType),
        TransformationLedgerRecord.cases
      );
      expectEveryCase(
        A.flatMap(rows, (row) =>
          row.recordType === "mail-store-exception" && row.failureCause !== undefined ? [row.failureCause._tag] : []
        ),
        MailFailureCause.cases
      );
      yield* refuseNextSchemaVersion(transformationLines, decodeTransformationLedgerRecordJson);
    })
  );

  it.effect("reads and rewrites the four family acceptance records byte for byte", () =>
    Effect.gen(function* () {
      const rows = yield* rewriteLedger(
        acceptanceLines,
        decodeRestorationAcceptanceRecordJson,
        encodeRestorationAcceptanceRecordJson
      );
      expect(A.map(rows, (row) => row.family)).toEqual(["preservation", "mail", "recycle", "legacy-word"]);
      yield* refuseNextSchemaVersion(acceptanceLines, decodeRestorationAcceptanceRecordJson);
    })
  );

  it.effect("reads and rewrites both verification report rows byte for byte", () =>
    Effect.gen(function* () {
      const rows = yield* rewriteLedger(
        verificationLines,
        decodeArchiveVerificationRecordJson,
        encodeArchiveVerificationRecordJson
      );
      expectEveryCase(
        A.map(rows, (row) => row.recordType),
        ArchiveVerificationRecord.cases
      );
    })
  );

  it.effect("reads and rewrites provenance rows with and without the optional copy fields", () =>
    rewriteLedger(provenanceLines, decodeCorpusProvenanceRecordJson, encodeCorpusProvenanceRecordJson)
  );

  it.effect("reads every inherited collector row", () =>
    Effect.gen(function* () {
      const rows = yield* rewriteLedger(
        collectorLines,
        decodeCollectorManifestRecordJson,
        encodeCollectorManifestRecordJson
      );
      expectEveryCase(
        A.map(rows, (row) => row.status),
        CollectorManifestRecord.cases
      );
    })
  );
});
