/**
 * Upgrade of operation deadlines scheduled before `@alchemy.run/domain` 2.0.0-beta.88.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { AlchemyPostgresTables } from "@beep/alchemy-postgres";
import * as V from "@beep/documents-domain/aggregates/VaultSync";
import { VaultSyncPassModel } from "@beep/documents-use-cases/aggregates/VaultSync";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { AlchemyPostgresConfig } from "@beep/alchemy-postgres";

/**
 * Copy the schedule row's operation id into each pending `ExpireLease` and
 * `RetryOperation` command saved without one.
 *
 * **Details**
 *
 * Before beta.88 a scheduled command carried only `attempt`, and the aggregate
 * key lived in the schedule row's `id`. Beta.88 decodes the stored command
 * with `operationId` required, so a pending deadline saved by the earlier
 * release would never decode or fire. Run this after `AlchemyPostgres.layer`
 * migrates its tables and before the Model host starts its schedule worker.
 * Rows that already carry `operationId`, and rows that are no longer pending,
 * are left alone, so running it again changes nothing.
 *
 * **Example** (Upgrade the default tables)
 *
 * ```ts
 * import { AlchemyPostgresConfig } from "@beep/alchemy-postgres"
 * import { upgradeSyncDeadlineKeys } from "@beep/documents-server/aggregates/Sync"
 *
 * const upgrade = upgradeSyncDeadlineKeys(AlchemyPostgresConfig.make({}))
 * console.log(typeof upgrade)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const upgradeSyncDeadlineKeys = Effect.fn("DocumentsVaultSync.upgradeDeadlineKeys")(function* (
  config: AlchemyPostgresConfig
) {
  const sql = yield* SqlClient.SqlClient;
  const { aggregateSchedule } = AlchemyPostgresTables.of(config);
  yield* sql`UPDATE ${sql(aggregateSchedule)}
    SET command = jsonb_set(command, '{operationId}', to_jsonb(id))
    WHERE model = ${VaultSyncPassModel.modelName}
      AND aggregate = ${V.SyncOperation.aggregateName}
      AND status = 'pending'
      AND command ->> '_tag' IN (${V.ExpireLease.tag}, ${V.RetryOperation.tag})
      AND command -> 'operationId' IS NULL`;
});
