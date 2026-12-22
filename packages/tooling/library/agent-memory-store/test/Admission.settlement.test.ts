/**
 * Synthetic hold-settlement fixtures labelled only by agent-memory-store-p3.
 * @packageDocumentation
 */
import {
  AdmissionOutcome,
  BaseExport,
  ConflictResolution,
  contentHashOf,
  HoldNotOpenError,
  HoldResolved,
  HoldResolvedEvent,
  InsertPlacement,
  LineageId,
  LogCursor,
  MemoryFilePath,
  NodeCreatedEvent,
  NodeId,
  NodeOperation,
  OperationBatch,
  revisionIdOf,
  StatusFields,
  WriteIdentifiedEvent,
  WriteIdentity,
} from "@beep/agent-memory-store";
import { Sha256Hex } from "@beep/schema";
import { describe, expect, it } from "@effect/vitest";
import { assertInstanceOf, assertSome } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { isBunRuntime, replayNodeId, TestPlatform } from "./projector-support.ts";
import { openWritingStore } from "./write-path-support.ts";

const author = LineageId.make("agent-memory-store-p3:settlement");
const path = MemoryFilePath.make("public-goals.md");
const text = "Public goal evidence remains with the existing claim.\n";
const fields = StatusFields.make({ lifecycles: [] });
const decodeCreated = S.decodeUnknownEffect(NodeCreatedEvent.payloadSchemaBinary);
const decodeIdentified = S.decodeUnknownEffect(WriteIdentifiedEvent.payloadSchemaBinary);
const decodeResolved = S.decodeUnknownEffect(HoldResolvedEvent.payloadSchemaBinary);
const encodeResolved = S.encodeEffect(HoldResolvedEvent.payloadSchemaBinary);
const encodeReceipt = S.encodeEffect(AdmissionOutcome);
const decodeReceipt = S.decodeEffect(AdmissionOutcome);
const receiptEquivalence = S.toEquivalence(AdmissionOutcome);
const resolvedEquivalence = S.toEquivalence(HoldResolved);
const batch = (operation: NodeOperation) =>
  OperationBatch.make({
    author,
    base: BaseExport.make({
      folderDigest: Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
      files: [],
      cursor: LogCursor.make(0),
    }),
    operations: [operation],
  });
const insert = (index: number, afterNodeId: O.Option<NodeId>, content: string) =>
  NodeOperation.cases.insert.make({
    nodeId: NodeId.make(replayNodeId(index)),
    filePath: path,
    kind: "paragraph",
    afterNodeId,
    text: content,
  });

describe.skipIf(!isBunRuntime)("hold settlement physical receipts", () => {
  it.layer(TestPlatform, { timeout: "30 seconds" })("public synthetic writes", (it) => {
    it.effect("settles held duplicate inserts with a physical revision and a separate durable claim identity", () =>
      Effect.gen(function* () {
        const store = yield* openWritingStore(":memory:", fields);
        const original = insert(980000, O.none(), text);
        const first = yield* store.admission.admit(batch(original));
        expect(A.getUnsafe(first, 0).outcome).toBe("landed");
        const anchor = insert(980001, O.none(), "Retired public insertion anchor.\n");
        yield* store.admission.admit(batch(anchor));
        const anchorHash = yield* contentHashOf(anchor.text);
        const anchorRevision = yield* revisionIdOf(anchor.nodeId, [], anchorHash);
        yield* store.admission.admit(
          batch(
            NodeOperation.cases.delete.make({
              nodeId: anchor.nodeId,
              expectedRevision: anchorRevision,
            })
          )
        );
        const cases: ReadonlyArray<readonly [number, ConflictResolution]> = [
          [
            980002,
            ConflictResolution.cases.theirs.make({ placement: InsertPlacement.makeOption({ afterNodeId: O.none() }) }),
          ],
          [
            980003,
            ConflictResolution.cases.merged.make({
              text,
              placement: InsertPlacement.makeOption({ afterNodeId: O.none() }),
            }),
          ],
        ];
        yield* Effect.forEach(
          cases,
          Effect.fnUntraced(function* ([index, resolution]: readonly [number, ConflictResolution]) {
            const submitted = insert(index, O.some(anchor.nodeId), text);
            const outcomes = yield* store.admission.admit(batch(submitted));
            const held = yield* Effect.fromOption(
              O.liftPredicate(AdmissionOutcome.guards.held)(A.getUnsafe(outcomes, 0))
            );
            const outcome = yield* store.admission.resolve(held.holdId, resolution);
            expect(outcome.outcome).toBe("landed");
            const settled = yield* Effect.fromOption(O.liftPredicate(AdmissionOutcome.guards.landed)(outcome));
            const contentHash = yield* contentHashOf(text);
            const revision = yield* revisionIdOf(submitted.nodeId, [], contentHash);
            expect(settled.nodeId).toBe(submitted.nodeId);
            expect(settled.revisionId).toBe(revision);
            assertSome(
              O.map(settled.claimIdentity, (identity) => identity.outcome),
              "deferred"
            );
            const claim = yield* Effect.fromOption(settled.claimIdentity.pipe(O.filter(WriteIdentity.guards.deferred)));
            expect(claim.targetNodeId).toBe(original.nodeId);
            const encoded = yield* S.encodeEffect(AdmissionOutcome)(settled);
            const decoded = yield* S.decodeEffect(AdmissionOutcome)(encoded);
            expect(decoded).toEqual(settled);
            const entries = yield* store.log.entriesAfter(LogCursor.make(0));
            const created = yield* Effect.forEach(
              A.filter(entries, (entry) => entry.event === NodeCreatedEvent.tag),
              (entry) => decodeCreated(entry.payload),
              { concurrency: 1 }
            );
            const identified = yield* Effect.forEach(
              A.filter(entries, (entry) => entry.event === WriteIdentifiedEvent.tag),
              (entry) => decodeIdentified(entry.payload),
              { concurrency: 1 }
            );
            const resolutions = yield* Effect.forEach(
              A.filter(entries, (entry) => entry.event === HoldResolvedEvent.tag),
              (entry) => decodeResolved(entry.payload),
              { concurrency: 1 }
            );
            assertSome(
              O.map(
                A.findFirst(created, (node) => node.nodeId === submitted.nodeId),
                (node) => node.text
              ),
              text
            );
            assertSome(
              O.map(
                A.findFirst(identified, (record) => record.nodeId === submitted.nodeId),
                (record) => record.identity
              ),
              O.getOrUndefined(settled.claimIdentity)
            );
            assertSome(
              O.flatMap(
                A.findFirst(resolutions, (record) => record.holdId === held.holdId),
                (record) => record.revisionId
              ),
              revision
            );
            const history = yield* store.log.history(submitted.nodeId);
            expect(history.length).toBe(1);
            const closed = yield* store.admission.held;
            expect(closed).toEqual([]);
            const retry = yield* Effect.flip(store.admission.resolve(held.holdId, resolution));
            assertInstanceOf(retry, HoldNotOpenError);
          }),
          { concurrency: 1 }
        );
      })
    );
  });
});

it.effect.prop(
  "generated landed receipts retain physical revisions, separate claim identities and flags through their codec",
  [Arbitrary.schema(AdmissionOutcome.cases.landed)],
  ([receipt]) =>
    Effect.gen(function* () {
      const encoded = yield* encodeReceipt(receipt);
      const decoded = yield* decodeReceipt(encoded);
      expect(decoded.outcome).toBe("landed");
      expect(receiptEquivalence(decoded, receipt)).toBe(true);
    }),
  { arbitrary: { runs: 100 } }
);

it.effect.prop(
  "generated hold-resolution payloads retain choices, optional physical revisions and journal keys in binary",
  [Arbitrary.schema(HoldResolved)],
  ([resolved]) =>
    Effect.gen(function* () {
      const bytes = yield* encodeResolved(resolved);
      const decoded = yield* decodeResolved(bytes);
      expect(resolvedEquivalence(decoded, resolved)).toBe(true);
      expect(HoldResolvedEvent.primaryKey(decoded)).toBe(resolved.holdId);
    }),
  { arbitrary: { runs: 100 } }
);
