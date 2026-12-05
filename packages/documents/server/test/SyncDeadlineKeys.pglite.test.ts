import { AlchemyPostgresConfig, AlchemyPostgresTables, encodeJson, migrate } from "@beep/alchemy-postgres";
import * as V from "@beep/documents-domain/aggregates/VaultSync";
import { upgradeSyncDeadlineKeys } from "@beep/documents-server/aggregates/Sync";
import { VaultSyncPassModel } from "@beep/documents-use-cases/aggregates/VaultSync";
import { makeLayer as makePgliteLayer } from "@beep/pglite/PgliteClient.service";
import { describe, expect, layer } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

const config = AlchemyPostgresConfig.make({});
const { aggregateSchedule } = AlchemyPostgresTables.of(config);
const operationId = "documents_sync_operation_a1";
const StoredCommand = S.Struct({ id: S.String, command_id: S.String, command: S.Unknown });
const decodeStored = S.decodeUnknownEffect(S.Array(StoredCommand));

const save = Effect.fn("test.saveSchedule")(function* (
  aggregate: string,
  commandId: string,
  command: { readonly _tag: string; readonly attempt: number },
  status: string
) {
  const sql = yield* SqlClient.SqlClient;
  const encoded = yield* encodeJson(command);
  yield* sql`INSERT INTO ${sql(aggregateSchedule)}
    (model, aggregate, id, command_id, command, meta, due_at, status, updated_at)
    VALUES (${VaultSyncPassModel.modelName}, ${aggregate}, ${operationId}, ${commandId},
      ${encoded}::jsonb, '{}'::jsonb, 0, ${status}, 0)`;
});

const stored = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql`SELECT id, command_id, command FROM ${sql(aggregateSchedule)} ORDER BY command_id`.pipe(
    Effect.flatMap(decodeStored)
  );
});

const commandOf = (rows: ReadonlyArray<typeof StoredCommand.Type>, commandId: string) =>
  A.findFirst(rows, (row) => row.command_id === commandId).pipe(
    O.map((row) => row.command),
    O.getOrUndefined
  );

describe("operation deadlines saved before beta.88", () => {
  layer(Layer.fresh(makePgliteLayer({})), { timeout: "1 minute" })("store", (it) => {
    it.effect("gain the row's operation id and decode as beta.88 commands", () =>
      Effect.gen(function* () {
        yield* migrate(config);
        yield* save(V.SyncOperation.aggregateName, "expire", { _tag: V.ExpireLease.tag, attempt: 1 }, "pending");
        yield* save(V.SyncOperation.aggregateName, "retry", { _tag: V.RetryOperation.tag, attempt: 2 }, "pending");
        yield* save(V.SyncOperation.aggregateName, "spent", { _tag: V.ExpireLease.tag, attempt: 3 }, "executed");
        yield* save("SyncItem", "other", { _tag: V.ExpireLease.tag, attempt: 4 }, "pending");

        yield* upgradeSyncDeadlineKeys(config);
        yield* upgradeSyncDeadlineKeys(config);
        const rows = yield* stored;

        const expire = yield* S.decodeUnknownEffect(V.ExpireLease)(commandOf(rows, "expire"));
        const retry = yield* S.decodeUnknownEffect(V.RetryOperation)(commandOf(rows, "retry"));
        expect([expire.operationId, expire.attempt]).toEqual([operationId, 1]);
        expect([retry.operationId, retry.attempt]).toEqual([operationId, 2]);
        expect(commandOf(rows, "spent")).toEqual({ _tag: V.ExpireLease.tag, attempt: 3 });
        expect(commandOf(rows, "other")).toEqual({ _tag: V.ExpireLease.tag, attempt: 4 });
      })
    );
  });
});
