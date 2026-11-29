import { appendTurnFinalizationUsageRecord, TurnFinalizationUsageAppend } from "@beep/epistemic-domain";
import * as UsageRecordTable from "@beep/epistemic-tables/entities/UsageRecord";
import { MigrationBundleConfig, makeDrizzle, makeDrizzleLayer, migrateBundle } from "@beep/postgres";
import { it } from "@beep/test-runner";
import { makePgliteIntegrationGate, makePgliteSqlTestLayer } from "@beep/test-utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { UsageRecordSink, UsageRecordSinkDrizzle } from "@/chat/UsageRecordSink";
import { migrateOnBoot } from "@/runtime/Migrations";
import { migrationBundle } from "@/runtime/Migrations.gen";

const { shouldRunPgliteIntegration, pgliteIntegrationTimeoutMillis } = makePgliteIntegrationGate();
const makeInProcessPgliteLayer = () =>
  Layer.fresh(makePgliteSqlTestLayer({ inProcess: { extensions: { btree_gist } }, mode: "in-process" }));

const decodeUsageAppend = S.decodeUnknownEffect(TurnFinalizationUsageAppend);
const UsageRecordActivityIdRow = S.Struct({ activity_id: S.NullOr(S.Finite) });
const optionalActivityMigrationName = "20260801021411_usage_record_optional_activity";
const migrationsBeforeOptionalActivity = A.filter(
  migrationBundle,
  (migration) => migration.name !== optionalActivityMigrationName
);

const usageAppendInput = {
  activityId: null,
  actor: { kind: "System", component: "Runtime" },
  costUsdApproxMicros: null,
  createdAt: 100,
  createdByPrincipal: { kind: "System", component: "Runtime" },
  credentialReference: null,
  entityType: "EpistemicUsageRecord",
  id: 1,
  inputTokens: 12,
  latencyMillis: null,
  metadata: { trace: "fixture" },
  model: "fixture-model",
  orgId: 1,
  outputTokens: 34,
  provider: "fixture",
  publicId: "epistemic_usage_record_a1",
  rowVersion: 1,
  schemaVersion: "0.0.0",
  source: "System",
  totalTokens: 46,
  unitCount: null,
  updatedAt: 101,
  updatedByPrincipal: { kind: "System", component: "Runtime" },
};

const migrateEpistemicUsage = Effect.fnUntraced(function* () {
  yield* migrateOnBoot;
});

const UsageRecordSinkLayer = UsageRecordSinkDrizzle.pipe(
  Layer.provideMerge(makeDrizzleLayer()),
  Layer.provideMerge(makeInProcessPgliteLayer()),
  Layer.provideMerge(BunCrypto.layer)
);

if (!shouldRunPgliteIntegration) {
  describe.skip("Professional desktop UsageRecordSink Drizzle PgLite integration", () => {});
} else {
  describe("Professional desktop UsageRecordSink Drizzle PgLite integration", { concurrent: false }, () => {
    it.layer(UsageRecordSinkLayer, { timeout: "5 minutes" })((it) => {
      it.effect(
        "preserves legacy activity provenance and persists a finalized turn UsageRecord",
        Effect.fnUntraced(function* () {
          const db = yield* makeDrizzle();
          yield* migrateBundle(
            db,
            MigrationBundleConfig.make({ migrations: migrationsBeforeOptionalActivity, migrationsSchema: "drizzle" })
          );
          const sql = (yield* SqlClient.SqlClient).withoutTransforms();
          yield* sql`
            INSERT INTO epistemic_usage_record (
              created_at,
              created_by_principal,
              org_id,
              public_id,
              row_version,
              schema_version,
              source,
              updated_at,
              updated_by_principal,
              activity_id,
              actor,
              metadata,
              model,
              provider,
              entity_type,
              id
            )
            VALUES (
              0,
              '{"kind":"System","component":"LegacyUsageRecord"}'::jsonb,
              1,
              'epistemic_usage_record_legacy',
              1,
              '0.0.0',
              'System',
              0,
              '{"kind":"System","component":"LegacyUsageRecord"}'::jsonb,
              1,
              '{"kind":"System","component":"LegacyUsageRecord"}'::jsonb,
              '{"legacy":true}'::jsonb,
              'legacy-model',
              'legacy-provider',
              'EpistemicUsageRecord',
              41
            )
          `;
          const legacyBefore = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: UsageRecordActivityIdRow,
            execute: () => sql`
              SELECT activity_id FROM epistemic_usage_record WHERE id = 41
            `,
          })();
          expect(legacyBefore).toEqual([{ activity_id: 1 }]);

          yield* migrateEpistemicUsage();
          const legacyAfter = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: UsageRecordActivityIdRow,
            execute: () => sql`
              SELECT activity_id FROM epistemic_usage_record WHERE id = 41
            `,
          })();
          expect(legacyAfter).toEqual([{ activity_id: 1 }]);

          const sink = yield* UsageRecordSink;

          const decodedUsageAppend = yield* decodeUsageAppend(usageAppendInput);
          const record = appendTurnFinalizationUsageRecord(decodedUsageAppend);
          yield* sink.append(record);

          const rows = yield* db.select().from(UsageRecordTable.Table);
          expect(rows).toHaveLength(2);
          const appended = A.findFirst(rows, (row) => row.publicId === usageAppendInput.publicId);
          pipe(appended, O.isSome, assertTrue);
          if (O.isSome(appended)) {
            expect(appended.value.provider).toBe("fixture");
            expect(appended.value.model).toBe("fixture-model");

            const decoded = yield* Effect.fromResult(UsageRecordTable.fromUsageRecordRow(appended.value));
            expect(decoded.provider).toBe("fixture");
            assertNone(decoded.activityId);
            expect(O.getOrNull(decoded.inputTokens)).toBe(12);
            assertNone(decoded.unitCount);
          }
        }),
        pgliteIntegrationTimeoutMillis
      );
    });
  });
}
