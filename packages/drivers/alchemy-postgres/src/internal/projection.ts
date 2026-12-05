/**
 * The Postgres projection store, mirroring `Domain.InMemory`'s: each key's
 * immutable input log accepts a delivery once per `(source, seq)`, is processed
 * in order in batches (`kit.options.batch`), and records what it processed and
 * the per-source checkpoints only once `kit.run` succeeded. Each source of a
 * key has its own cursor row, so one key's cost does not grow with its sources.
 */
import { targetId } from "@alchemy.run/domain/CatchUp";
import { A, O, R } from "@beep/utils";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as MutableHashMap from "effect/MutableHashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as S from "effect/Schema";
import { AcceptedJson, CursorRow, encodeJson, PartitionRow } from "../AlchemyPostgres.schema.ts";
import { orDieAs, rowsOf } from "./host.ts";
import type * as DomainPlatform from "@alchemy.run/domain/Platform";
import type * as Projection from "@alchemy.run/domain/Projection";
import type * as SqlError from "effect/sql/SqlError";
import type { HostContext } from "./host.ts";

const decodePartitions = rowsOf(PartitionRow);
const decodeAccepted = rowsOf(AcceptedJson);
const decodeCoalescedMax = S.decodeUnknownEffect(S.NonEmptyArray(S.Struct({ position: S.Int })));
const decodeKeys = rowsOf(S.Struct({ key: S.String }));
const decodeOldest = S.decodeUnknownEffect(S.NonEmptyArray(AcceptedJson));
const decodeCursors = rowsOf(CursorRow);

const emptyPartition = PartitionRow.make({ processed: 0 });

const lastSeqPerSource = (accepted: ReadonlyArray<AcceptedJson>) =>
  A.reduce(accepted, MutableHashMap.empty<string, number>(), (last, { delivery }) =>
    MutableHashMap.set(
      last,
      delivery.source,
      Math.max(
        O.getOrElse(MutableHashMap.get(last, delivery.source), () => 0),
        delivery.seq
      )
    )
  );

/** Host one projection. */
export const makeProjectionStore =
  (ctx: HostContext) => (_definition: Projection.Any, kit: DomainPlatform.ProjectionKit) =>
    Effect.gen(function* () {
      const { modelName, now, scope, sql, tables } = ctx;
      const name = kit.name;
      const consumerId = `projection:${name}`;
      const orDie = orDieAs("receive")(tables.projectionPartition);
      yield* ctx.resetConsumer(
        consumerId,
        kit.generation,
        Effect.all(
          [
            sql`DELETE FROM ${sql(tables.projectionPartition)} WHERE model = ${modelName} AND projection = ${name}`,
            sql`DELETE FROM ${sql(tables.projectionCursor)} WHERE model = ${modelName} AND projection = ${name}`,
            sql`DELETE FROM ${sql(tables.consumerInput)} WHERE model = ${modelName} AND consumer = ${consumerId}`,
          ],
          { concurrency: 1, discard: true }
        )
      );
      const lockOf = (key: string) => `projection:${name}/${key}`;
      const batch = kit.options.batch;
      const target = targetId({
        kind: "projection",
        name,
        ...(kit.generation > 0 ? { generation: kit.generation } : {}),
      });

      const partitionOf = (key: string) =>
        sql`SELECT processed FROM ${sql(tables.projectionPartition)}
        WHERE model = ${modelName} AND projection = ${name} AND key = ${key}`.pipe(
          Effect.flatMap(decodePartitions),
          Effect.map((rows) => O.getOrElse(A.head(rows), () => emptyPartition))
        );
      const saveProcessed = (key: string, processed: number) =>
        sql`INSERT INTO ${sql(tables.projectionPartition)} (model, projection, key, processed)
        VALUES (${modelName}, ${name}, ${key}, ${processed})
        ON CONFLICT (model, projection, key) DO UPDATE SET processed = EXCLUDED.processed`;
      const intakeOf = (key: string, source: string) =>
        sql`SELECT source, intake, processed FROM ${sql(tables.projectionCursor)}
        WHERE model = ${modelName} AND projection = ${name} AND key = ${key} AND source = ${source}`.pipe(
          Effect.flatMap(decodeCursors),
          Effect.map((rows) =>
            O.getOrElse(
              O.map(A.head(rows), ({ intake }) => intake),
              () => 0
            )
          )
        );
      const accept = (key: string, source: string, seq: number) =>
        sql`INSERT INTO ${sql(tables.projectionCursor)} (model, projection, key, source, intake)
        VALUES (${modelName}, ${name}, ${key}, ${source}, ${seq})
        ON CONFLICT (model, projection, key, source) DO UPDATE SET intake = EXCLUDED.intake`;
      const markProcessed = (key: string, last: MutableHashMap.MutableHashMap<string, number>) =>
        Effect.forEach(
          last,
          ([source, seq]) => sql`UPDATE ${sql(tables.projectionCursor)}
          SET processed = GREATEST(processed, ${seq})
          WHERE model = ${modelName} AND projection = ${name} AND key = ${key} AND source = ${source}`,
          { concurrency: 1, discard: true }
        );
      const checkpointsOf = (key: string, sources: ReadonlyArray<string> | undefined) =>
        sql`SELECT source, intake, processed FROM ${sql(tables.projectionCursor)}
        WHERE model = ${modelName} AND projection = ${name} AND key = ${key} AND processed > 0
          ${O.match(O.fromUndefinedOr(sources), {
            onNone: () => sql.literal(""),
            onSome: A.match({
              onEmpty: () => sql.literal("AND FALSE"),
              onNonEmpty: (only) => sql`AND ${sql.in("source", only)}`,
            }),
          })}`.pipe(
          Effect.flatMap(decodeCursors),
          Effect.map(
            A.reduce(R.empty<string, number>(), (checkpoints, { processed, source }) => ({
              ...checkpoints,
              [source]: processed,
            }))
          )
        );
      const countOf = (key: string) =>
        sql`SELECT COALESCE(MAX(position), 0)::int AS position FROM ${sql(tables.consumerInput)}
        WHERE model = ${modelName} AND consumer = ${consumerId} AND key = ${key}`.pipe(
          Effect.flatMap(decodeCoalescedMax),
          Effect.map((rows) => A.headNonEmpty(rows).position)
        );
      const inputs = (key: string, after: number, limit: number) =>
        sql`SELECT position, delivery, at FROM ${sql(tables.consumerInput)}
        WHERE model = ${modelName} AND consumer = ${consumerId} AND key = ${key} AND position > ${after}
        ORDER BY position LIMIT ${limit}`.pipe(Effect.flatMap(decodeAccepted));

      const keysWithArmedTimer = MutableHashSet.empty<string>();

      const process = (key: string, flush: boolean): Effect.Effect<void> =>
        ctx.exclusive(lockOf(key))(run(key, flush)).pipe(orDie);

      const background = (work: Effect.Effect<void>) =>
        sql.afterCommit(
          Effect.forkIn(work.pipe(Effect.catchCause(ctx.logFailure(`projection ${name}`))), scope).pipe(Effect.asVoid)
        );
      const kick = (key: string, flush: boolean) => background(process(key, flush));

      const run = Effect.fnUntraced(function* (
        key: string,
        flush: boolean
      ): Effect.fn.Return<void, SqlError.SqlError | S.SchemaError> {
        const partition = yield* partitionOf(key);
        const count = yield* countOf(key);
        if (partition.processed >= count) return;
        const size = batch?.size ?? 1;
        const at = yield* now;
        const oldest = yield* sql`SELECT position, delivery, at FROM ${sql(tables.consumerInput)}
            WHERE model = ${modelName} AND consumer = ${consumerId} AND key = ${key} AND position > ${partition.processed}
            ORDER BY position LIMIT 1`.pipe(Effect.flatMap(decodeOldest));
        const waited = at - A.headNonEmpty(oldest).at;
        if (!flush && batch !== undefined && count - partition.processed < size && waited < batch.waitMillis) {
          if (!MutableHashSet.has(keysWithArmedTimer, key)) {
            MutableHashSet.add(keysWithArmedTimer, key);
            yield* background(
              Duration.millis(batch.waitMillis - waited).pipe(
                Effect.sleep,
                Effect.andThen(Effect.sync(() => MutableHashSet.remove(keysWithArmedTimer, key))),
                Effect.andThen(process(key, true))
              )
            );
          }
          return;
        }
        const accepted = yield* inputs(key, partition.processed, size);
        yield* kit.run(key, accepted);
        yield* markProcessed(key, lastSeqPerSource(accepted));
        yield* saveProcessed(key, partition.processed + A.length(accepted));
        yield* run(key, flush);
      });

      const intake = (delivery: DomainPlatform.Delivery): Effect.Effect<void> =>
        (delivery.target.generation ?? 0) < kit.generation
          ? Effect.void
          : ctx
              .exclusive(lockOf(delivery.key))(
                Effect.gen(function* () {
                  if ((yield* intakeOf(delivery.key, delivery.source)) >= delivery.seq) return;
                  const partition = yield* partitionOf(delivery.key);
                  const count = yield* countOf(delivery.key);
                  const at = yield* now;
                  const json = yield* encodeJson(delivery);
                  yield* sql`INSERT INTO ${sql(tables.consumerInput)}
                  (model, consumer, key, position, source, source_seq, delivery, at)
                  VALUES (${modelName}, ${consumerId}, ${delivery.key}, ${count + 1}, ${delivery.source},
                    ${delivery.seq}, ${json}::jsonb, ${at})`;
                  yield* accept(delivery.key, delivery.source, delivery.seq);
                  yield* saveProcessed(delivery.key, partition.processed);
                  yield* kick(delivery.key, false);
                })
              )
              .pipe(orDie);

      const consumer = ctx.consumerKeys({
        id: consumerId,
        target,
        lockOf,
        singleSource: kit.singleSource,
        history: kit.history,
        apply: (_key, deliveries) => Effect.forEach(deliveries, intake, { concurrency: 1, discard: true }),
      });

      const resumeUnfinishedKeys = sql`SELECT partition.key FROM ${sql(tables.projectionPartition)} partition
        WHERE partition.model = ${modelName} AND partition.projection = ${name}
          AND partition.processed < (
            SELECT COALESCE(MAX(position), 0) FROM ${sql(tables.consumerInput)} input
            WHERE input.model = partition.model AND input.consumer = ${consumerId} AND input.key = partition.key
          )`.pipe(
        Effect.flatMap(decodeKeys),
        Effect.flatMap(Effect.forEach(({ key }) => kick(key, false), { discard: true })),
        orDie
      );
      ctx.workers.push(resumeUnfinishedKeys);

      return {
        receive: Effect.fn("AlchemyPostgres.Projection.receive")(function* (delivery: DomainPlatform.Delivery) {
          if (yield* consumer(delivery.key).admit(target, [delivery])) yield* intake(delivery);
        }),
        checkpoints: (key, sources) => checkpointsOf(key, sources).pipe(orDie),
      } satisfies DomainPlatform.ProjectionStore;
    }).pipe(orDieAs("receive")(ctx.tables.projectionPartition));
