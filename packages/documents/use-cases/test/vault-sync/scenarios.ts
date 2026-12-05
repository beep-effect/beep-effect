import * as V from "@beep/documents-domain/aggregates/VaultSync";
import {
  DestinationNames,
  DestinationRecovery,
  OperationDeadlines,
  OperationFailures,
  VaultSyncModel,
  VaultSyncPolicies,
} from "@beep/documents-use-cases/aggregates/VaultSync";
import { describe, expect, it, layer } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as A from "effect/Array";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as H from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type * as Platform from "@alchemy.run/domain/Platform";

const destination = V.DestinationId.make("documents_sync_destination_avaultmain");
const itemId = (n: string) => V.ItemId.make(`documents_sync_item_a${n}`);
const opId = (n: string) => V.OperationId.make(`documents_sync_operation_a${Str.toLowerCase(n)}`);
const path = V.VaultRelPath.make("folder/file.txt");
const remote = V.RemoteItemId.make("box-1");
const input = (n: string, type: V.OperationType = "uploadFile"): V.OperationInput =>
  V.OperationInput.make({
    destinationId: destination,
    itemId: itemId(n),
    type,
    path,
    digest: "sha256:a",
    generation: 1,
    parentRequired: true,
    idempotencyKey: opId(n),
  });
const observe = (n: string): V.ItemObservation =>
  V.ItemObservation.make({
    destinationId: destination,
    workspaceId: 1,
    path: V.VaultRelPath.make(`folder/${n}.txt`),
    kind: "file",
    digest: "sha256:a",
    generation: 1,
    operationId: opId(n),
    type: "uploadFile",
    parentRequired: true,
  });
const eventually = <A, E, R>(effect: Effect.Effect<A, E, R>, predicate: (a: A) => boolean) =>
  effect.pipe(Effect.repeat({ until: predicate, schedule: Schedule.spaced("10 millis") }), Effect.timeout("5 seconds"));

export const scenarios = <E>({
  name,
  platform,
}: {
  readonly name: string;
  readonly platform: Layer.Layer<Platform.Platform, E>;
}) => {
  const hosted = VaultSyncModel.layer(VaultSyncPolicies).pipe(
    Layer.provide(platform),
    Layer.provideMerge(SecureRandom.layerWebCrypto)
  );
  describe(name, () => {
    it.effect("declarations are valid", () => Layer.build(hosted));
    layer(VaultSyncPolicies.pipe(Layer.provideMerge(hosted), Layer.merge(RuntimeContext.phantom)), {
      excludeTestServices: true,
      concurrent: false,
      timeout: "20 seconds",
    })("vault sync", (it) => {
      it.effect("name reservation serializes competing claims and releases the old name after rename", () =>
        Effect.gen(function* () {
          const names = yield* V.DestinationNameReservation;
          const destinations = yield* V.SyncDestination;
          const key = V.reservationKey({ orgId: 1, name: "beep-vault" });
          yield* names.send(
            V.ClaimDestinationName.make({
              reservationKey: key,
              claim: { destinationId: destination, orgId: 1, workspaceId: 1, name: "Beep-Vault", previousName: null },
            })
          );
          yield* eventually(destinations.get(destination), (s) => s._tag === "Registered");
          const rejected = yield* names
            .send(
              V.ClaimDestinationName.make({
                reservationKey: key,
                claim: {
                  destinationId: V.DestinationId.make("documents_sync_destination_other1"),
                  orgId: 1,
                  workspaceId: 2,
                  name: "beep-vault",
                  previousName: null,
                },
              })
            )
            .pipe(Effect.flip);
          expect(rejected.rule).toBe("name-held");
          yield* names.send(
            V.ClaimDestinationName.make({
              reservationKey: V.reservationKey({ orgId: 1, name: "renamed" }),
              claim: {
                destinationId: destination,
                orgId: 1,
                workspaceId: 1,
                name: "renamed",
                previousName: "Beep-Vault",
              },
            })
          );
          yield* eventually(names.get(key), (s) => s === null);
          const actual1 = yield* destinations.get(destination);
          expect(actual1).toMatchObject({ name: "renamed" });
        })
      );
      it.effect(
        "stale and cross-org renames release only the rejected claim; case-only renames keep their reservation",
        () =>
          Effect.gen(function* () {
            const names = yield* V.DestinationNameReservation;
            const destinations = yield* V.SyncDestination;
            const id = V.DestinationId.make("documents_sync_destination_avaultrace");
            const old = V.reservationKey({ orgId: 1, name: "raceold" });
            yield* names.send(
              V.ClaimDestinationName.make({
                reservationKey: old,
                claim: { destinationId: id, orgId: 1, workspaceId: 1, name: "raceold", previousName: null },
              })
            );
            yield* eventually(destinations.get(id), (s) => s._tag === "Registered");
            const rejected = V.reservationKey({ orgId: 1, name: "racenew" });
            yield* names.send(
              V.ClaimDestinationName.make({
                reservationKey: rejected,
                claim: { destinationId: id, orgId: 1, workspaceId: 1, name: "racenew", previousName: "stale" },
              })
            );
            yield* eventually(names.get(rejected), (s) => s === null);
            yield* names.send(
              V.ClaimDestinationName.make({
                reservationKey: old,
                claim: { destinationId: id, orgId: 1, workspaceId: 1, name: "RACEOLD", previousName: "raceold" },
              })
            );
            yield* eventually(destinations.get(id), (s) => s._tag === "Registered" && s.name === "RACEOLD");
            const otherOrg = V.reservationKey({ orgId: 2, name: "foreign" });
            yield* names.send(
              V.ClaimDestinationName.make({
                reservationKey: otherOrg,
                claim: { destinationId: id, orgId: 2, workspaceId: 1, name: "foreign", previousName: "RACEOLD" },
              })
            );
            yield* eventually(names.get(otherOrg), (s) => s === null);
            const state = yield* destinations.get(id);
            const reservation = yield* names.get(old);
            expect(state).toMatchObject({ name: "RACEOLD", orgId: 1 });
            expect(reservation).not.toBe(null);
          })
      );
      it.effect(
        "cursor failures retain the durable position, pause/resume is explicit, and paths have one owner (I6,I7,I21)",
        () =>
          Effect.gen(function* () {
            const destinations = yield* V.SyncDestination;
            yield* destinations.send(
              V.RecordDestinationPoll.make({ destinationId: destination, position: "p1", error: null })
            );
            yield* destinations.send(
              V.RecordDestinationPoll.make({ destinationId: destination, position: "p2", error: "pollEvents" })
            );
            yield* destinations.send(V.PauseDestination.make({ destinationId: destination }));
            const actual2 = yield* destinations.get(destination);
            expect(actual2).toMatchObject({
              cursor: "p1",
              cursorError: "pollEvents",
              paused: true,
            });
            yield* destinations.send(V.ResolveDestinationRoot.make({ destinationId: destination, rootId: remote }));
            yield* destinations.send(
              V.ClaimItemPath.make({ destinationId: destination, path, itemId: itemId("path1") })
            );
            const rejected = yield* destinations
              .send(V.ClaimItemPath.make({ destinationId: destination, path, itemId: itemId("path2") }))
              .pipe(Effect.flip);
            expect(rejected.rule).toBe("path-held");
            yield* destinations.send(
              V.ReleaseItemPath.make({ destinationId: destination, path, itemId: itemId("path2") })
            );
            const state = yield* destinations.get(destination);
            expect(state._tag === "Registered" && H.size(state.paths)).toBe(1);
          })
      );
      it.effect("observations queue and retarget the same public operation, and protect one slot (I3,I4,I5)", () =>
        Effect.gen(function* () {
          const items = yield* V.SyncItem;
          const operations = yield* V.SyncOperation;
          yield* items.send(V.ObserveItem.make({ itemId: itemId("queue"), observation: observe("queue") }));
          yield* eventually(operations.get(opId("queue")), (s) => s !== null);
          yield* items.send(
            V.ObserveItem.make({
              itemId: itemId("queue"),
              observation: { ...observe("queue"), generation: 2, digest: "sha256:b" },
            })
          );
          yield* eventually(operations.get(opId("queue")), (s) => s?.input.generation === 2);
          const actual3 = yield* operations.get(opId("queue"));
          expect(actual3).toMatchObject({
            input: { idempotencyKey: opId("queue"), digest: "sha256:b" },
          });
          const rejected = yield* items
            .send(
              V.ObserveItem.make({
                itemId: itemId("queue"),
                observation: { ...observe("queue"), generation: 3, operationId: opId("other") },
              })
            )
            .pipe(Effect.flip);
          expect(rejected.rule).toBe("operation-slot-held");
        })
      );
      it.effect("missing parent and remote ids leave operations queued without an attempt (I9,I10)", () =>
        Effect.gen(function* () {
          const ops = yield* V.SyncOperation;
          for (const type of V.OperationType.literals) {
            const id = opId(`gate${type}`);
            yield* ops.send(
              V.QueueOperation.make({ operationId: id, input: { ...input("gate", type), idempotencyKey: id } })
            );
            const parent = yield* ops
              .send(
                V.LeaseOperation.make({
                  operationId: id,
                  holder: "worker",
                  leaseMillis: 10000,
                  parentRemoteId: null,
                  itemRemoteId: null,
                })
              )
              .pipe(Effect.flip);
            expect(parent.rule).toBe("parent-remote-id");
            if (type !== "ensureFolder" && type !== "uploadFile") {
              const missing = yield* ops
                .send(
                  V.LeaseOperation.make({
                    operationId: id,
                    holder: "worker",
                    leaseMillis: 10000,
                    parentRemoteId: remote,
                    itemRemoteId: null,
                  })
                )
                .pipe(Effect.flip);
              expect(missing.rule).toBe("item-remote-id");
            }
            const actual4 = yield* ops.get(id);
            expect(actual4).toMatchObject({ status: "queued", attempts: 0 });
          }
        })
      );
      it.effect("lease expiry requeues and a stale holder cannot complete (I2,I18)", () =>
        Effect.gen(function* () {
          const ops = yield* V.SyncOperation;
          const id = opId("expiry");
          yield* ops.send(V.QueueOperation.make({ operationId: id, input: input("expiry") }));
          yield* ops.send(
            V.LeaseOperation.make({
              operationId: id,
              holder: "first",
              leaseMillis: 750,
              parentRemoteId: remote,
              itemRemoteId: null,
            })
          );
          const busy = yield* ops
            .send(
              V.LeaseOperation.make({
                operationId: id,
                holder: "other",
                leaseMillis: 750,
                parentRemoteId: remote,
                itemRemoteId: null,
              })
            )
            .pipe(Effect.flip);
          expect(busy.rule).toBe("not-queued");
          yield* eventually(ops.get(id), (s) => s?.status === "queued");
          yield* ops.send(
            V.LeaseOperation.make({
              operationId: id,
              holder: "second",
              leaseMillis: 10000,
              parentRemoteId: remote,
              itemRemoteId: null,
            })
          );
          const stale = yield* ops
            .send(V.CompleteOperation.make({ operationId: id, holder: "first", attempt: 1 }))
            .pipe(Effect.flip);
          expect(stale.rule).toBe("stale-lease");
          yield* ops.send(V.ExpireLease.make({ operationId: id, attempt: 1 }));
          const actual5 = yield* ops.get(id);
          expect(actual5).toMatchObject({ status: "leased", attempts: 2 });
          yield* ops.send(V.CompleteOperation.make({ operationId: id, holder: "second", attempt: 2 }));
        })
      );
      it.effect(
        "retryable errors schedule backoff, terminal errors fail immediately, superseded ops never revive (I16)",
        () =>
          Effect.gen(function* () {
            const ops = yield* V.SyncOperation;
            const expected = { retry: "retrying", terminal: "failed", budget: "failed" } as const;
            for (const n of ["retry", "terminal", "budget"] as const) {
              yield* ops.send(V.QueueOperation.make({ operationId: opId(n), input: input(n) }));
              yield* ops.send(
                V.LeaseOperation.make({
                  operationId: opId(n),
                  holder: "worker",
                  leaseMillis: 10000,
                  parentRemoteId: remote,
                  itemRemoteId: null,
                })
              );
              yield* ops.send(
                V.FailOperation.make({
                  operationId: opId(n),
                  holder: "worker",
                  attempt: 1,
                  retryable: n !== "terminal",
                  maxAttempts: n === "budget" ? 1 : 3,
                  backoffMillis: 750,
                  reason: "uploadFile",
                })
              );
              const failed = yield* ops.get(opId(n));
              expect(
                failed,
                "each state is read right after its own failure, before the 750 ms retry deadline fires"
              ).toMatchObject({ status: expected[n] });
            }
            yield* eventually(ops.get(opId("retry")), (s) => s?.status === "queued");
            yield* ops.send(V.ReviveOperation.make({ operationId: opId("terminal") }));
            yield* ops.send(V.SupersedeOperation.make({ operationId: opId("terminal"), reason: "kind-replaced" }));
            yield* ops.send(V.ReviveOperation.make({ operationId: opId("terminal") }));
            const actual9 = yield* ops.get(opId("terminal"));
            expect(actual9).toMatchObject({ status: "superseded" });
          })
      );
      it.effect("kind replacement supersedes prior operation slots", () =>
        Effect.gen(function* () {
          const items = yield* V.SyncItem;
          const ops = yield* V.SyncOperation;
          yield* items.send(V.ObserveItem.make({ itemId: itemId("kind"), observation: observe("kind") }));
          yield* eventually(ops.get(opId("kind")), (s) => s !== null);
          yield* items.send(
            V.ObserveItem.make({
              itemId: itemId("kind"),
              observation: {
                ...observe("kind"),
                kind: "folder",
                digest: null,
                type: "ensureFolder",
                generation: 2,
                operationId: opId("folder"),
              },
            })
          );
          yield* eventually(ops.get(opId("kind")), (s) => s?.status === "superseded");
          yield* eventually(ops.get(opId("folder")), (s) => s?.input.type === "ensureFolder");
        })
      );
      it.effect(
        "remote event dedupe and workspace review scope hold; correction queues before closure (I8,I12,I13,I14)",
        () =>
          Effect.gen(function* () {
            const conflicts = yield* V.SyncConflict;
            const registry = yield* V.ConflictEventRegistry;
            const ops = yield* V.SyncOperation;
            const record = V.ConflictRecord.make({
              publicId: V.ConflictId.make("documents_sync_conflict_a1"),
              destinationId: destination,
              workspaceId: 1,
              remoteEventId: "event-1",
              itemId: itemId("review"),
              evidence: "remote moved",
              reviewed: false,
            });
            yield* registry.send(V.RecordConflict.make({ destinationId: destination, record }));
            yield* registry.send(
              V.RecordConflict.make({
                destinationId: destination,
                record: { ...record, publicId: V.ConflictId.make("documents_sync_conflict_a2") },
              })
            );
            const reserved = yield* registry.get(destination);
            expect(H.size(reserved)).toBe(1);
            yield* eventually(conflicts.get(record.publicId), (s) => s !== null);
            const foreign = yield* conflicts
              .send(
                V.ReviewConflict.make({
                  conflictId: record.publicId,
                  remoteEventId: "event-1",
                  workspaceId: 2,
                  destinationId: destination,
                  healOperationId: opId("heal"),
                  correction: null,
                })
              )
              .pipe(Effect.flip);
            expect(foreign.rule).toBe("conflict-not-found");
            yield* conflicts.send(
              V.ReviewConflict.make({
                conflictId: record.publicId,
                remoteEventId: "event-1",
                workspaceId: 1,
                destinationId: destination,
                healOperationId: opId("heal"),
                correction: { operationId: opId("review"), input: input("review", "moveItem") },
              })
            );
            yield* eventually(conflicts.get(record.publicId), (s) => s?.reviewed === true);
            const actual10 = yield* ops.get(opId("review"));
            expect(actual10).toMatchObject({ status: "queued" });
          })
      );

      it.effect("a reviewed remote rename of a tracked item takes the corrective slot (I14)", () =>
        Effect.gen(function* () {
          const items = yield* V.SyncItem;
          const ops = yield* V.SyncOperation;
          const conflicts = yield* V.SyncConflict;
          const registry = yield* V.ConflictEventRegistry;
          const renamed = itemId("renamed");
          yield* items.send(
            V.ObserveItem.make({ itemId: renamed, observation: { ...observe("renamed"), parentRequired: false } })
          );
          yield* eventually(ops.get(opId("renamed")), (s) => s !== null);
          yield* items.send(
            V.MarkItemPushed.make({
              itemId: renamed,
              remoteId: V.RemoteItemId.make("remote-renamed"),
              generation: 1,
              operationId: opId("renamed"),
            })
          );
          const record = V.ConflictRecord.make({
            publicId: V.ConflictId.make("documents_sync_conflict_arenamed"),
            destinationId: destination,
            workspaceId: 1,
            remoteEventId: "event-renamed",
            itemId: renamed,
            evidence: "remote rename",
            kind: "remoteRename",
            reviewed: false,
          });
          yield* registry.send(V.RecordConflict.make({ destinationId: destination, record }));
          yield* eventually(conflicts.get(record.publicId), (s) => s !== null);
          const item = yield* eventually(items.get(renamed), (s) => s?.remoteId !== null);
          const correction = yield* Effect.fromOption(V.reviewCorrection({ record, item }));
          expect(correction.input.type).toBe("renameItem");
          yield* conflicts.send(
            V.ReviewConflict.make({
              conflictId: record.publicId,
              remoteEventId: record.remoteEventId,
              workspaceId: 1,
              destinationId: destination,
              healOperationId: opId("renamedheal"),
              correction,
            })
          );
          yield* eventually(conflicts.get(record.publicId), (s) => s?.reviewed === true);
          const slotted = yield* eventually(items.get(renamed), (s) => H.has(s?.slots ?? H.empty(), "renameItem"));
          expect(slotted === null ? null : O.getOrNull(H.get(slotted.slots, "renameItem"))).toBe(
            correction.operationId
          );
          const queued = yield* ops.get(correction.operationId);
          expect(queued).toMatchObject({ status: "queued", input: { type: "renameItem", generation: 2 } });
        })
      );

      it.effect("terminal failures mark the item error and reconnect revives only failed operations", () =>
        Effect.gen(function* () {
          const items = yield* V.SyncItem;
          const ops = yield* V.SyncOperation;
          const destinations = yield* V.SyncDestination;
          const queue = yield* V.OperationQueue;
          yield* items.send(V.ObserveItem.make({ itemId: itemId("recovery"), observation: observe("recovery") }));
          yield* eventually(ops.get(opId("recovery")), (s) => s !== null);
          yield* ops.send(
            V.LeaseOperation.make({
              operationId: opId("recovery"),
              holder: "worker",
              leaseMillis: 10000,
              parentRemoteId: remote,
              itemRemoteId: null,
            })
          );
          yield* ops.send(
            V.FailOperation.make({
              operationId: opId("recovery"),
              holder: "worker",
              attempt: 1,
              retryable: false,
              maxAttempts: 3,
              backoffMillis: 10,
              reason: "uploadFile",
            })
          );
          yield* eventually(items.get(itemId("recovery")), (s) => s?.status === "error");
          yield* eventually(
            queue.get(V.SyncDestination.ref(destination)),
            (s) => O.isSome(s) && O.exists(H.get(s.value, opId("recovery")), (r) => r?.status === "failed")
          );
          yield* destinations.send(V.ResumeDestination.make({ destinationId: destination }));
          yield* eventually(ops.get(opId("recovery")), (s) => s?.status === "queued" && s.attempts === 0);
          yield* ops.send(
            V.LeaseOperation.make({
              operationId: opId("recovery"),
              holder: "next",
              leaseMillis: 10000,
              parentRemoteId: remote,
              itemRemoteId: null,
            })
          );
          yield* ops.send(V.ExpireLease.make({ operationId: opId("recovery"), attempt: 1 }));
          const recovered = yield* ops.get(opId("recovery"));
          expect(recovered).toMatchObject({ status: "leased", attempts: 1, leaseEpoch: 2 });
        })
      );
      it.effect("review without correction returns the item to pending and queues a fresh healing operation", () =>
        Effect.gen(function* () {
          const items = yield* V.SyncItem;
          const conflicts = yield* V.SyncConflict;
          const registry = yield* V.ConflictEventRegistry;
          const ops = yield* V.SyncOperation;
          yield* items.send(V.ObserveItem.make({ itemId: itemId("healed"), observation: observe("healed") }));
          yield* eventually(ops.get(opId("healed")), (s) => s !== null);
          yield* items.send(V.FlagItemDrift.make({ itemId: itemId("healed") }));
          const publicId = V.ConflictId.make("documents_sync_conflict_aheal");
          yield* registry.send(
            V.RecordConflict.make({
              destinationId: destination,
              record: {
                publicId,
                destinationId: destination,
                workspaceId: 1,
                remoteEventId: "heal-event",
                itemId: itemId("healed"),
                evidence: "remote edit",
                reviewed: false,
              },
            })
          );
          yield* eventually(conflicts.get(publicId), (s) => s !== null);
          yield* conflicts.send(
            V.ReviewConflict.make({
              conflictId: publicId,
              remoteEventId: "heal-event",
              destinationId: destination,
              workspaceId: 1,
              correction: null,
              healOperationId: opId("healfresh"),
            })
          );
          yield* eventually(ops.get(opId("healfresh")), (s) => s?.status === "queued");
          yield* eventually(conflicts.get(publicId), (s) => s?.reviewed === true);
          const healed = yield* items.get(itemId("healed"));
          expect(healed).toMatchObject({ status: "pending", observation: { operationId: opId("healfresh") } });
        })
      );

      it.effect("rejected first registration and rename-before-registration release their new claims", () =>
        Effect.gen(function* () {
          const names = yield* V.DestinationNameReservation;
          const destinations = yield* V.SyncDestination;
          const existing = V.DestinationId.make("documents_sync_destination_avaultrace");
          const duplicate = V.reservationKey({ orgId: 1, name: "duplicate" });
          yield* names.send(
            V.ClaimDestinationName.make({
              reservationKey: duplicate,
              claim: { destinationId: existing, orgId: 1, workspaceId: 1, name: "duplicate", previousName: null },
            })
          );
          yield* eventually(names.get(duplicate), (s) => s === null);
          const absent = V.DestinationId.make("documents_sync_destination_avaultabsent");
          const missing = V.reservationKey({ orgId: 1, name: "missing" });
          yield* names.send(
            V.ClaimDestinationName.make({
              reservationKey: missing,
              claim: {
                destinationId: absent,
                orgId: 1,
                workspaceId: 1,
                name: "missing",
                previousName: "never-registered",
              },
            })
          );
          yield* eventually(names.get(missing), (s) => s === null);
          const unchanged = yield* destinations.get(absent);
          expect(unchanged).toEqual({ _tag: "Unregistered" });
          const old = V.reservationKey({ orgId: 1, name: "raceold" });
          const claim = V.NameClaim.make({
            destinationId: existing,
            orgId: 1,
            workspaceId: 2,
            name: "RaceOld",
            previousName: "RACEOLD",
          });
          const receipt = yield* names.send(V.ClaimDestinationName.make({ reservationKey: old, claim }));
          const handler = yield* DestinationNames;
          const ref = V.DestinationNameReservation.ref(old);
          yield* handler({
            key: ref,
            source: ref,
            route: undefined,
            event: V.DestinationNameClaimed.make({ claim }),
            state: undefined,
            envelope: {
              id: old,
              stream: receipt.stream,
              seq: receipt.version,
              at: DateTime.makeUnsafe(1000),
              commandId: "claim-replay",
              correlationId: "claim-replay",
            },
          });
          const retained = yield* names.get(old);
          expect(
            retained,
            "at-least-once replay finishes the rejected rename and retains the current name's claim"
          ).not.toBe(null);
        })
      );
      it.effect("connection recovery with an empty operation queue is an idempotent no-op", () =>
        Effect.gen(function* () {
          const destinations = yield* V.SyncDestination;
          const queue = yield* V.OperationQueue;
          const id = V.DestinationId.make("documents_sync_destination_aemptyrecovery");
          const ref = V.SyncDestination.ref(id);
          yield* destinations.send(
            V.RegisterDestination.make({ destinationId: id, orgId: 1, workspaceId: 1, name: "empty" })
          );
          const receipt = yield* destinations.send(V.ResumeDestination.make({ destinationId: id }));
          const handler = yield* DestinationRecovery;
          const trigger = {
            key: ref,
            source: ref,
            route: undefined,
            event: V.DestinationConnected.make({}),
            state: undefined,
            envelope: {
              id,
              stream: receipt.stream,
              seq: receipt.version,
              at: DateTime.makeUnsafe(1000),
              commandId: "empty-replay",
              correlationId: "empty-replay",
            },
          };
          yield* handler(trigger);
          yield* handler(trigger);
          const rows = yield* queue.get(ref);
          assertNone(rows);
        })
      );
      it.effect("reviewing an untracked remote item closes the conflict without a local item command", () =>
        Effect.gen(function* () {
          const registry = yield* V.ConflictEventRegistry;
          const conflicts = yield* V.SyncConflict;
          const id = V.ConflictId.make("documents_sync_conflict_aorphan");
          yield* registry.send(
            V.RecordConflict.make({
              destinationId: destination,
              record: {
                publicId: id,
                destinationId: destination,
                workspaceId: 1,
                remoteEventId: "orphan",
                itemId: null,
                evidence: "untracked remote item",
                reviewed: false,
              },
            })
          );
          yield* eventually(conflicts.get(id), (s) => s !== null);
          yield* conflicts.send(
            V.ReviewConflict.make({
              conflictId: id,
              remoteEventId: "orphan",
              destinationId: destination,
              workspaceId: 1,
              correction: null,
              healOperationId: opId("unused"),
            })
          );
          yield* eventually(conflicts.get(id), (s) => s?.reviewed === true);
        })
      );
      it.effect("healing an already queued operation retargets it without superseding its stable id", () =>
        Effect.gen(function* () {
          const items = yield* V.SyncItem;
          const ops = yield* V.SyncOperation;
          const id = itemId("queuedheal");
          const operation = opId("queuedheal");
          yield* items.send(V.ObserveItem.make({ itemId: id, observation: observe("queuedheal") }));
          yield* eventually(ops.get(operation), (s) => s?.status === "queued");
          yield* items.send(V.ReturnItemToPending.make({ itemId: id, operationId: operation }));
          yield* eventually(ops.get(operation), (s) => s?.input.generation === 2);
          const state = yield* ops.get(operation);
          expect(state).toMatchObject({ status: "queued", attempts: 0 });
        })
      );
      it.effect(
        "redelivering an executed stale deadline after success is idempotent and absent failure snapshots do nothing",
        () =>
          Effect.gen(function* () {
            const ops = yield* V.SyncOperation;
            const deadline = yield* OperationDeadlines;
            const failures = yield* OperationFailures;
            const id = opId("deadlinereplay");
            const ref = V.SyncOperation.ref(id);
            yield* ops.send(
              V.QueueOperation.make({ operationId: id, input: { ...input("deadlinereplay"), idempotencyKey: id } })
            );
            const receipt = yield* ops.send(
              V.LeaseOperation.make({
                operationId: id,
                holder: "worker",
                leaseMillis: 60000,
                parentRemoteId: remote,
                itemRemoteId: null,
              })
            );
            const event = yield* Effect.fromOption(A.findFirst(receipt.events, S.is(V.OperationLeased)));
            const envelope = {
              id,
              stream: receipt.stream,
              seq: receipt.version,
              at: DateTime.makeUnsafe(event.expiresAt - 60000),
              commandId: "lease-replay",
              correlationId: "lease-replay",
            };
            yield* ops.send(V.CompleteOperation.make({ operationId: id, holder: "worker", attempt: event.attempt }));
            const expired = yield* ops.send(V.ExpireLease.make({ operationId: id, attempt: event.attempt }), {
              commandId: `${receipt.stream}:${receipt.version}:deadline`,
            });
            expect(expired.events, "a late timer is already irrelevant after success").toEqual([]);
            yield* deadline({ key: ref, source: ref, route: undefined, event, state: undefined, envelope });
            const state = yield* ops.get(id);
            expect(
              state,
              "redelivering the original lease event after its real-id timer leaves the success intact"
            ).toMatchObject({
              status: "succeeded",
              attempts: 1,
            });
            yield* failures({
              key: ref,
              source: ref,
              route: undefined,
              event: V.OperationFailed.make({ reason: "uploadFile" }),
              state: null,
              envelope,
            });
            const retained = yield* ops.get(id);
            expect(retained).toEqual(state);
          })
      );
      it.effect("a foreign operation id records a terminal item failure and later deliveries keep flowing", () =>
        Effect.gen(function* () {
          const items = yield* V.SyncItem;
          const ops = yield* V.SyncOperation;
          const owner = itemId("owner");
          const intruder = itemId("intruder");
          const held = opId("owner");
          yield* items.send(V.ObserveItem.make({ itemId: owner, observation: observe("owner") }));
          yield* eventually(ops.get(held), (s) => s !== null);
          yield* items.send(
            V.ObserveItem.make({ itemId: intruder, observation: { ...observe("intruder"), operationId: held } })
          );
          yield* eventually(items.get(intruder), (s) => s?.status === "error");
          yield* items.send(
            V.ObserveItem.make({
              itemId: intruder,
              observation: { ...observe("intruder"), operationId: held, generation: 2, digest: "sha256:b" },
            })
          );
          yield* eventually(items.get(intruder), (s) => s?.observation.generation === 2 && s.status === "error");
          const failed = yield* items.get(intruder);
          expect(
            failed?.slots.pipe(H.get("uploadFile")),
            "QueueOperation permanently refuses a replayed observation naming an operation another item owns"
          ).toEqual(O.some(held));
          yield* items.send(V.ReturnItemToPending.make({ itemId: intruder, operationId: opId("intruderheal") }));
          yield* eventually(ops.get(opId("intruderheal")), (s) => s?.status === "queued");
          const owned = yield* ops.get(held);
          expect(
            owned,
            "healing the intruder queues a fresh operation and leaves the owner's operation alone"
          ).toMatchObject({
            status: "queued",
            input: { itemId: owner, generation: 1 },
          });
        })
      );
      it.effect("a correction refused by its operation keeps the conflict open for another review", () =>
        Effect.gen(function* () {
          const registry = yield* V.ConflictEventRegistry;
          const conflicts = yield* V.SyncConflict;
          const ops = yield* V.SyncOperation;
          const id = V.ConflictId.make("documents_sync_conflict_arefused");
          const held = opId("refusedheld");
          yield* ops.send(V.QueueOperation.make({ operationId: held, input: input("refusedheld") }));
          yield* registry.send(
            V.RecordConflict.make({
              destinationId: destination,
              record: {
                publicId: id,
                destinationId: destination,
                workspaceId: 1,
                remoteEventId: "refused-event",
                itemId: itemId("refusedreview"),
                evidence: "remote moved",
                reviewed: false,
              },
            })
          );
          yield* eventually(conflicts.get(id), (s) => s !== null);
          const review = (operationId: V.OperationId) =>
            conflicts.send(
              V.ReviewConflict.make({
                conflictId: id,
                remoteEventId: "refused-event",
                destinationId: destination,
                workspaceId: 1,
                healOperationId: opId("refusedunused"),
                correction: {
                  operationId,
                  input: { ...input("refusedreview", "moveItem"), idempotencyKey: operationId },
                },
              })
            );
          yield* review(held);
          yield* review(opId("refusedfresh"));
          yield* eventually(conflicts.get(id), (s) => s?.reviewed === true);
          const fresh = yield* ops.get(opId("refusedfresh"));
          expect(
            fresh,
            "the second review applies only because the refused first one left the conflict open"
          ).toMatchObject({
            status: "queued",
            input: { itemId: itemId("refusedreview") },
          });
          const untouched = yield* ops.get(held);
          expect(untouched).toMatchObject({ status: "queued", input: { itemId: itemId("refusedheld") } });
        })
      );
      it.effect("healing an item the slice never tracked closes the review without a stalled delivery", () =>
        Effect.gen(function* () {
          const registry = yield* V.ConflictEventRegistry;
          const conflicts = yield* V.SyncConflict;
          const items = yield* V.SyncItem;
          const id = V.ConflictId.make("documents_sync_conflict_auntrackedheal");
          yield* registry.send(
            V.RecordConflict.make({
              destinationId: destination,
              record: {
                publicId: id,
                destinationId: destination,
                workspaceId: 1,
                remoteEventId: "untracked-heal",
                itemId: itemId("untrackedheal"),
                evidence: "remote edit",
                reviewed: false,
              },
            })
          );
          yield* eventually(conflicts.get(id), (s) => s !== null);
          yield* conflicts.send(
            V.ReviewConflict.make({
              conflictId: id,
              remoteEventId: "untracked-heal",
              destinationId: destination,
              workspaceId: 1,
              correction: null,
              healOperationId: opId("untrackedheal"),
            })
          );
          yield* eventually(conflicts.get(id), (s) => s?.reviewed === true);
          const untracked = yield* items.get(itemId("untrackedheal"));
          expect(untracked).toBe(null);
        })
      );
      it.effect("a failed operation for an untracked item completes its failure delivery", () =>
        Effect.gen(function* () {
          const ops = yield* V.SyncOperation;
          const items = yield* V.SyncItem;
          const failures = yield* OperationFailures;
          const id = opId("untrackedfail");
          const ref = V.SyncOperation.ref(id);
          const receipt = yield* ops.send(V.QueueOperation.make({ operationId: id, input: input("untrackedfail") }));
          const state = yield* ops.get(id);
          yield* failures({
            key: ref,
            source: ref,
            route: undefined,
            event: V.OperationFailed.make({ reason: "uploadFile" }),
            state,
            envelope: {
              id,
              stream: receipt.stream,
              seq: receipt.version,
              at: DateTime.makeUnsafe(1000),
              commandId: "failure-replay",
              correlationId: "failure-replay",
            },
          });
          const untracked = yield* items.get(itemId("untrackedfail"));
          expect(untracked).toBe(null);
        })
      );
      it.effect("read contracts route org/destination state without exposing a transport", () =>
        Effect.gen(function* () {
          const list = yield* V.DestinationList;
          const queue = yield* V.OperationQueue;
          const status = yield* V.VaultSyncStatus;
          yield* eventually(list.get(V.WorkspaceKey.make("1:1")), O.isSome);
          const rows = yield* eventually(queue.get(V.SyncDestination.ref(destination)), O.isSome);
          expect(O.isSome(rows) && H.size(rows.value)).toBeGreaterThan(0);
          yield* eventually(status.get(V.SyncDestination.ref(destination)), O.isSome);
        })
      );
    });
  });
};
