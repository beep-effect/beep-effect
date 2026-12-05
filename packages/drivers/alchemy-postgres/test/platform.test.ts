/**
 * Postgres platform behaviour outside the shared conformance suite: what it
 * refuses to host, its migrations, its default configuration and how it treats
 * a stored row it cannot read.
 */

import * as Domain from "@alchemy.run/domain";
import { Internals } from "@alchemy.run/domain/Model";
import {
  AlchemyPostgresConfig,
  AlchemyPostgresError,
  AlchemyPostgresPlatform,
  AlchemyPostgresTables,
  CursorRow,
  migrate,
  ScheduleRow,
} from "@beep/alchemy-postgres";
import { PgliteTestLayer } from "@beep/pglite/Pglite.test-layer";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { describe, layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Str from "effect/String";
import * as SqlClient from "effect/sql/SqlClient";

const CardId = S.String.pipe(S.brand("UnitCardId"));
class CardIssued extends Domain.Event("CardIssued", { holder: S.String }) {}
class IssueCard extends Domain.Command("IssueCard", {
  input: { cardId: CardId, holder: S.String },
  events: [CardIssued],
}) {}
class Card extends Domain.Aggregate("Card", {
  id: CardId,
  state: S.Union([S.TaggedStruct("Blank", {}), S.TaggedStruct("Issued", { holder: S.String })]),
  initial: { _tag: "Blank" },
  commands: [IssueCard],
  keyOf: (command) => command.cardId,
  decide: { IssueCard: (_state, command) => [CardIssued.make({ holder: command.holder })] },
  evolve: { CardIssued: (_state, event) => ({ _tag: "Issued" as const, holder: event.holder }) },
}) {}
const audits = MutableHashMap.empty<string, number>();
const auditsOf = (id: string) => O.getOrElse(MutableHashMap.get(audits, id), () => 0);
class CardAudit extends Domain.Policy("CardAudit", { from: Card, on: [CardIssued] }) {}
const CardAuditLive = CardAudit.toLayer(
  Effect.succeed(
    Effect.fn(function* ({ source }) {
      const run = auditsOf(source.id) + 1;
      MutableHashMap.set(audits, source.id, run);
      if (Str.startsWith("flaky-")(source.id) && run === 1) return yield* Effect.die("flaky audit");
    })
  )
);
class Unit extends Domain.Model("Unit", { aggregates: [Card], policies: [CardAudit] }) {}

const defectOf =
  <Schema extends S.Top>(schema: Schema) =>
  <E>(cause: Cause.Cause<E>) =>
    cause.pipe(Cause.squash, O.fromNullishOr, O.filter(S.is(schema)));

const TableName = S.Struct({ tablename: S.String });
const rowsOf = <Schema extends S.Codec<unknown>>(row: Schema) => S.decodeUnknownEffect(S.Array(row));
const decodeTableNames = rowsOf(TableName);

const OutboxRow = S.Struct({ status: S.String, attempts: S.Int, locked_until: S.Int });
const decodeOutboxRows = rowsOf(OutboxRow);

const StoredRow = S.Struct({ principal: S.NullOr(S.String), source_kind: S.NullOr(S.String) });
const decodeStoredRows = rowsOf(StoredRow);

const hosted = Unit.layer(CardAuditLive).pipe(
  Layer.provideMerge(AlchemyPostgresPlatform.layer()),
  Layer.provideMerge(Layer.merge(PgliteTestLayer, NodeCrypto.layer))
);

describe("AlchemyPostgresPlatform", () => {
  layer(hosted, { timeout: "30 seconds", excludeTestServices: true, concurrent: false })("on PGlite", (it) => {
    it.effect("migrates idempotently under a custom table prefix", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const config = AlchemyPostgresConfig.make({ tablePrefix: "custom_" });
        yield* migrate(config);
        yield* migrate(config);
        const rows =
          yield* sql`SELECT tablename FROM pg_tables WHERE tablename LIKE 'custom\\_%' ORDER BY tablename`.pipe(
            Effect.flatMap(decodeTableNames)
          );
        const tables = AlchemyPostgresTables.of(config);
        deepStrictEqual(
          A.map(rows, ({ tablename }) => tablename),
          A.sort(
            [
              tables.aggregateEvent,
              tables.aggregateInstance,
              tables.aggregateReceipt,
              tables.aggregateSchedule,
              tables.delivery,
              tables.hostedModel,
              tables.consumerGeneration,
              tables.consumerInput,
              tables.viewKey,
              tables.viewEntry,
              tables.projectionPartition,
              tables.projectionCursor,
              tables.hostKey,
              tables.streamKey,
              tables.streamEntry,
              tables.backfillKv,
              tables.backfillJob,
            ],
            Order.String
          )
        );
      })
    );

    it.effect("renames the outbox's #2825 `aggregate` column to `producer` on migrate", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`CREATE TABLE legacy_delivery (position bigserial PRIMARY KEY, model text NOT NULL,
          aggregate text NOT NULL, status text NOT NULL)`;
        const config = AlchemyPostgresConfig.make({ tablePrefix: "legacy_" });
        yield* migrate(config);
        yield* migrate(config);
        const rows = yield* sql`SELECT column_name AS tablename FROM information_schema.columns
          WHERE table_name = 'legacy_delivery' AND column_name IN ('aggregate', 'producer')`.pipe(
          Effect.flatMap(decodeTableNames)
        );
        deepStrictEqual(rows, [{ tablename: "producer" }]);
      })
    );

    it.effect("moves a beta.87 partition's per-source intake and checkpoints into cursor rows on migrate", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`CREATE TABLE cursorless_projection_partition (model text NOT NULL, projection text NOT NULL,
          key text NOT NULL, intake jsonb NOT NULL, checkpoints jsonb NOT NULL, processed integer NOT NULL,
          PRIMARY KEY (model, projection, key))`;
        yield* sql`INSERT INTO cursorless_projection_partition VALUES
          ('Shop', 'Ledger', 'k-1', '{"Order/a":3,"Order/b":1}'::jsonb, '{"Order/a":2}'::jsonb, 2)`;
        const config = AlchemyPostgresConfig.make({ tablePrefix: "cursorless_" });
        yield* migrate(config);
        yield* migrate(config);
        const cursors = yield* sql`SELECT source, intake, processed FROM cursorless_projection_cursor
          WHERE model = 'Shop' AND projection = 'Ledger' AND key = 'k-1' ORDER BY source`.pipe(
          Effect.flatMap(rowsOf(CursorRow))
        );
        deepStrictEqual(
          A.map(cursors, ({ source, intake, processed }) => [source, intake, processed]),
          [
            ["Order/a", 3, 2],
            ["Order/b", 1, 0],
          ]
        );
        const columns = yield* sql`SELECT column_name AS tablename FROM information_schema.columns
          WHERE table_name = 'cursorless_projection_partition' ORDER BY column_name`.pipe(
          Effect.flatMap(decodeTableNames)
        );
        deepStrictEqual(
          A.map(columns, ({ tablename }) => tablename),
          ["key", "model", "processed", "projection"]
        );
      })
    );

    it.effect("fails migrate with an AlchemyPostgresError when a table name is taken by another relation", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`CREATE VIEW broken_delivery AS SELECT 1 AS position`;
        const error = yield* migrate(AlchemyPostgresConfig.make({ tablePrefix: "broken_" })).pipe(Effect.flip);
        deepStrictEqual(
          [error._tag, error.operation],
          ["AlchemyPostgresError", "migrate"],
          "CREATE TABLE IF NOT EXISTS skips a view under the outbox's name; its index cannot"
        );
      })
    );

    it.effect("leaves outbox rows of an aggregate this host does not run for a host that does", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO alchemy_delivery
          (model, producer, source, source_seq, target_kind, target_name, target_key, delivery, status, at)
          VALUES ('Unit', 'Ghost', 'Ghost/g-1', 1, 'policy', 'Haunting', 'Ghost/g-1', '{}'::jsonb, 'pending', 0)`;
        const cards = yield* Card;
        yield* cards.send(IssueCard.make({ cardId: CardId.make("wakes-the-worker"), holder: "quin" }));
        yield* Effect.sleep(Duration.millis(600));
        const rows = yield* sql`SELECT status, attempts, locked_until FROM alchemy_delivery
          WHERE model = 'Unit' AND producer = 'Ghost'`.pipe(Effect.flatMap(decodeOutboxRows));
        deepStrictEqual(rows, [{ status: "pending", attempts: 0, locked_until: 0 }]);
      })
    );

    it.effect("a failed delivery frees the rest of its batch for the next pass", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const cards = yield* Card;
        const flaky = CardId.make("flaky-batch");
        const steady = CardId.make("steady-batch");

        yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* cards.send(IssueCard.make({ cardId: flaky, holder: "rae" }));
            yield* cards.send(IssueCard.make({ cardId: steady, holder: "sol" }));
          })
        );
        const runs = yield* Effect.sync(() => [auditsOf(flaky), auditsOf(steady)]).pipe(
          Effect.repeat({
            until: ([first, second]) => first === 2 && second === 1,
            schedule: Schedule.spaced(Duration.millis(20)),
          }),
          Effect.timeout(Duration.seconds(15))
        );
        deepStrictEqual(runs, [2, 1], "both rows commit in one transaction, so one pass claims both");
      })
    );

    it.effect("leaves the provenance columns empty without a provenance mapping", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const cards = yield* Card;
        const id = CardId.make("plain");
        yield* cards.send(IssueCard.make({ cardId: id, holder: "pat" }));
        const rows = yield* sql`SELECT principal, source_kind FROM alchemy_aggregate_event
          WHERE model = 'Unit' AND aggregate = 'Card' AND id = ${id}`.pipe(Effect.flatMap(decodeStoredRows));
        deepStrictEqual(rows, [{ principal: null, source_kind: null }]);
      })
    );

    it.effect("replaying an arming preserves its deadline and never recommits an accepted command", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const cards = yield* Card;
        const internals = yield* Internals;
        const store = yield* Effect.fromOption(O.fromUndefinedOr(internals.aggregates.get("Card")));
        const id = CardId.make("schedule-replay");
        const command = { _tag: "IssueCard", cardId: id, holder: "pat" };
        const meta = { commandId: "accepted-arming", context: {} };
        yield* store.send(id, command, meta);
        const due = yield* store.schedule(id, "reminder", command, meta, { afterMillis: 50 });
        const replayedDue = yield* store.schedule(
          id,
          "reminder",
          { _tag: "IssueCard", cardId: id, holder: "replacement" },
          meta,
          {
            afterMillis: 60_000,
          }
        );
        deepStrictEqual(replayedDue, due);
        const statuses = yield* sql`SELECT id, command_id, command, meta, due_at, status
          FROM alchemy_aggregate_schedule WHERE model = 'Unit' AND aggregate = 'Card'
          AND id = ${id} AND command_id = 'reminder'`.pipe(
          Effect.flatMap(rowsOf(ScheduleRow)),
          Effect.map(A.map((row) => row.status)),
          Effect.repeat({ until: (rows) => A.contains(rows, "executed"), schedule: Schedule.spaced("20 millis") }),
          Effect.timeout("10 seconds")
        );
        deepStrictEqual(statuses, ["executed"]);
        const state = yield* cards.get(id);
        deepStrictEqual(state, { _tag: "Issued", holder: "pat" });
        const events = yield* Effect.fromOption(O.fromUndefinedOr(store.events));
        const committed = yield* events(id);
        deepStrictEqual(
          A.map(committed, ({ envelope }) => envelope.seq),
          [1]
        );
      })
    );

    it.effect("dies with an AlchemyPostgresError naming the read when a stored event is unreadable", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const internals = yield* Internals;
        const store = yield* Effect.fromOption(O.fromUndefinedOr(internals.aggregates.get("Card")));
        const events = yield* Effect.fromOption(O.fromUndefinedOr(store.events));
        const id = CardId.make("corrupt");
        yield* sql`INSERT INTO alchemy_aggregate_event
          (model, aggregate, id, seq, tag, event, envelope, command_id, context, at)
          VALUES ('Unit', 'Card', ${id}, 1, 'CardIssued', '{"_tag":"CardIssued"}'::jsonb,
            '{"seq":"not a number"}'::jsonb, 'c-1', '{}'::jsonb, 0)`;
        const cause = yield* events(id).pipe(Effect.sandbox, Effect.flip);
        const defect = cause.pipe(defectOf(AlchemyPostgresError));
        deepStrictEqual(
          defect.pipe(O.map(({ operation, table }) => [operation, table.pipe(O.getOrNull)])),
          O.some(["read", "alchemy_aggregate_event"])
        );
      })
    );
  });
});

const shortLease = Unit.layer(CardAuditLive).pipe(
  Layer.provideMerge(AlchemyPostgresPlatform.layer(AlchemyPostgresConfig.make({ leaseMillis: 1_000 }))),
  Layer.provideMerge(Layer.merge(PgliteTestLayer, NodeCrypto.layer))
);

describe("AlchemyPostgresPlatform delivery lease", () => {
  layer(shortLease, { timeout: "30 seconds", excludeTestServices: true })("on PGlite", (it) => {
    it.effect("redelivers a row a crashed host left leased once the lease lapses, not before", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const cards = yield* Card;
        const id = CardId.make("orphaned-lease");
        yield* cards.send(IssueCard.make({ cardId: id, holder: "kit" }));
        yield* Effect.sync(() => auditsOf(id)).pipe(
          Effect.repeat({ until: (runs) => runs === 1, schedule: Schedule.spaced(Duration.millis(20)) }),
          Effect.timeout(Duration.seconds(10))
        );
        const leasedAt = yield* Clock.currentTimeMillis;
        const deadHostLeaseMillis = 60_000;
        yield* sql`UPDATE alchemy_delivery
          SET status = 'pending', locked_until = ${leasedAt + deadHostLeaseMillis}, claimed_by = 'dead-host'
          WHERE model = 'Unit' AND source = ${`Card/${id}`}`;
        const severalWorkerPolls = Duration.millis(1_000);
        yield* Effect.sleep(severalWorkerPolls);
        deepStrictEqual(
          auditsOf(id),
          1,
          "the dead host's lease runs well past this check, so a slow runner cannot see it lapse first"
        );
        const lapsedAt = yield* Clock.currentTimeMillis;
        yield* sql`UPDATE alchemy_delivery SET locked_until = ${lapsedAt - 1}
          WHERE model = 'Unit' AND source = ${`Card/${id}`}`;
        const runs = yield* Effect.sync(() => auditsOf(id)).pipe(
          Effect.repeat({ until: (count) => count === 2, schedule: Schedule.spaced(Duration.millis(20)) }),
          Effect.timeout(Duration.seconds(10))
        );
        deepStrictEqual(runs, 2, "once the lease lapses, the next poll claims the row again");
      })
    );
  });
});

const holds = MutableHashMap.empty<string, number>();
const holdsOf = (id: string) => O.getOrElse(MutableHashMap.get(holds, id), () => 0);
class CardHold extends Domain.Policy("CardHold", { from: Card, on: [CardIssued] }) {}
const CardHoldLive = CardHold.toLayer(
  Effect.succeed(
    Effect.fn(function* ({ source }) {
      MutableHashMap.set(holds, source.id, holdsOf(source.id) + 1);
      return yield* Effect.never;
    })
  )
);
class Holding extends Domain.Model("Holding", { aggregates: [Card], policies: [CardHold] }) {}

const holding = Holding.layer(CardHoldLive).pipe(Layer.provideMerge(AlchemyPostgresPlatform.layer()));

describe("AlchemyPostgresPlatform delivery lease on close", () => {
  layer(Layer.merge(PgliteTestLayer, NodeCrypto.layer), { timeout: "60 seconds", excludeTestServices: true })(
    "on PGlite",
    (it) => {
      it.effect("frees the row it was delivering when the host closes, without counting an attempt", () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const id = CardId.make("closing-host");
          const scope = yield* Scope.make();
          const context = yield* Layer.buildWithScope(holding, scope);
          yield* Context.get(context, Card).send(IssueCard.make({ cardId: id, holder: "lee" }));
          yield* Effect.sync(() => holdsOf(id)).pipe(
            Effect.repeat({ until: (runs) => runs === 1, schedule: Schedule.spaced(Duration.millis(20)) }),
            Effect.timeout(Duration.seconds(10))
          );
          yield* Scope.close(scope, Exit.void);
          const rows = yield* sql`SELECT status, attempts, locked_until FROM alchemy_delivery
          WHERE model = 'Holding' AND source = ${`Card/${id}`}`.pipe(Effect.flatMap(decodeOutboxRows));
          deepStrictEqual(
            rows,
            [{ status: "pending", attempts: 0, locked_until: 0 }],
            "the default 30-second lease outlives the test, so locked_until 0 shows the close freed the row"
          );
        })
      );
    }
  );
});
