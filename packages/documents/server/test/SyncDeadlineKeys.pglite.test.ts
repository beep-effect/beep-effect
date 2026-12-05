import { AlchemyPostgresConfig, AlchemyPostgresTables, encodeJson, migrate } from "@beep/alchemy-postgres";
import * as V from "@beep/documents-domain/aggregates/VaultSync";
import { upgradeSyncDeadlineKeys } from "@beep/documents-server/aggregates/Sync";
import { VaultSyncPassModel } from "@beep/documents-use-cases/aggregates/VaultSync";
import { makeLayer as makePgliteLayer } from "@beep/pglite/PgliteClient.service";
import { fcRuns } from "@beep/test-utils";
import { describe, expect, layer } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";
import * as SqlClient from "effect/sql/SqlClient";

const config = AlchemyPostgresConfig.make({});
const { aggregateSchedule } = AlchemyPostgresTables.of(config);
const Deadline = S.Union([V.ExpireLease, V.RetryOperation]);
const encodeDeadline = S.encodeEffect(Deadline);
const StoredCommand = S.Struct({ command_id: S.String, command: S.Unknown });
const decodeStored = S.decodeUnknownEffect(S.Array(StoredCommand));
const decodeStoredJson = S.decodeUnknownEffect(
  S.fromJsonString(S.Struct({ _tag: S.String, operationId: S.String, attempt: S.Int }))
);

const save = Effect.fn("test.saveSchedule")(function* (
  aggregate: string,
  id: string,
  commandId: string,
  command: object,
  status: string
) {
  const sql = yield* SqlClient.SqlClient;
  const encoded = yield* encodeJson(command);
  yield* sql`INSERT INTO ${sql(aggregateSchedule)}
    (model, aggregate, id, command_id, command, meta, due_at, status, updated_at)
    VALUES (${VaultSyncPassModel.modelName}, ${aggregate}, ${id}, ${commandId},
      ${encoded}::jsonb, '{}'::jsonb, 0, ${status}, 0)`;
});

const storedCommands = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql`SELECT command_id, command FROM ${sql(aggregateSchedule)}`.pipe(Effect.flatMap(decodeStored));
});

const commandOf = (rows: ReadonlyArray<typeof StoredCommand.Type>, commandId: string) =>
  A.findFirst(rows, (row) => row.command_id === commandId).pipe(
    O.map((row) => row.command),
    O.getOrUndefined
  );

const clear = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* migrate(config);
  yield* sql`DELETE FROM ${sql(aggregateSchedule)}`;
});

describe("operation deadlines saved before beta.88", () => {
  layer(Layer.fresh(makePgliteLayer({})), { timeout: "2 minutes" })("store", (it) => {
    it.effect.prop(
      "a pending deadline saved without its key upgrades to the beta.88 command",
      { deadline: Arbitrary.schema(Deadline) },
      ({ deadline }) =>
        Effect.gen(function* () {
          yield* clear;
          const current = yield* encodeDeadline(deadline);
          const encoded = yield* encodeJson(current);
          const stored = yield* decodeStoredJson(encoded);
          const saved = Struct.omit(stored, ["operationId"]);
          yield* save(V.SyncOperation.aggregateName, deadline.operationId, "pending", saved, "pending");
          yield* save(V.SyncOperation.aggregateName, deadline.operationId, "spent", saved, "executed");
          yield* save("SyncItem", deadline.operationId, "other", saved, "pending");

          yield* upgradeSyncDeadlineKeys(config);
          yield* upgradeSyncDeadlineKeys(config);

          const rows = yield* storedCommands;
          expect(commandOf(rows, "pending")).toEqual(stored);
          expect(commandOf(rows, "spent")).toEqual(saved);
          expect(commandOf(rows, "other")).toEqual(saved);
        }),
      { arbitrary: fcRuns(20) }
    );
  });
});
