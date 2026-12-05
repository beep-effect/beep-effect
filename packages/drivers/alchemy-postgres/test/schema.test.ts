/**
 * Row schemas over each driver's numeric shapes: PGlite returns `bigint`
 * columns as numbers, postgres.js as decimal strings, and `@effect/sql-pg` as
 * native `bigint`. Every row with such a column decodes all three.
 */
import { AcceptedJson, DeliveryRow, ScheduleRow, StreamEntryRow, ViewEntryRow } from "@beep/alchemy-postgres";
import { describe, expect, it } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const delivery = {
  target: { kind: "policy", name: "Provisioning" },
  key: "Account/a-1",
  source: "Account/a-1",
  seq: 1,
  origin: "Account",
  tag: "Opened",
  event: { _tag: "Opened" },
  envelope: { id: "a-1", stream: "Account/a-1", seq: 1, at: 0, commandId: "c-1" },
};

describe("bigint columns", () => {
  it.effect.prop(
    "an outbox row's position decodes the same from a number, a decimal string and a native bigint",
    [Arbitrary.schema(S.Int.check(S.isGreaterThanOrEqualTo(0)))],
    ([position]) =>
      Effect.gen(function* () {
        const positions = yield* Effect.forEach(
          [position, `${position}`, BigInt(position)],
          (shape) =>
            S.decodeUnknownEffect(DeliveryRow)({ position: shape, producer: "Account", delivery }).pipe(
              Effect.map((row) => row.position)
            ),
          { concurrency: 1 }
        );
        deepStrictEqual(positions, [position, position, position]);
      })
  );

  it.effect.prop(
    "a schedule deadline decodes the same across SQL drivers",
    [Arbitrary.schema(S.Int.check(S.isGreaterThanOrEqualTo(0)))],
    ([deadline]) =>
      Effect.gen(function* () {
        const deadlines = yield* Effect.forEach(
          [deadline, `${deadline}`, BigInt(deadline)],
          (due_at) =>
            S.decodeEffect(ScheduleRow)({
              id: "a-1",
              command_id: "reminder",
              command: { _tag: "Remind" },
              meta: { commandId: "arming-1", context: {} },
              status: "pending",
              due_at,
            }).pipe(Effect.map((row) => row.due_at)),
          { concurrency: 1 }
        );
        deepStrictEqual(deadlines, [deadline, deadline, deadline]);
      })
  );

  it.effect("an accepted input's time decodes from a native bigint", () =>
    Effect.gen(function* () {
      const accepted = yield* S.decodeUnknownEffect(AcceptedJson)({ position: 1, delivery, at: 1_700_000_000_000n });
      deepStrictEqual([accepted.position, accepted.at], [1, 1_700_000_000_000]);
    })
  );

  it.effect("a value that is no integer in any shape is refused", () =>
    Effect.gen(function* () {
      const refused = yield* Effect.forEach(
        ["seven", 7.5],
        (position) =>
          S.decodeUnknownEffect(DeliveryRow)({ position, producer: "Account", delivery }).pipe(
            Effect.flip,
            Effect.map(S.isSchemaError)
          ),
        { concurrency: 1 }
      );
      deepStrictEqual(refused, [true, true]);
    })
  );
});

describe("entries written before roots were kept", () => {
  it.effect.prop(
    "a view entry row keeps its columns and carries a root only when it stored one",
    [Arbitrary.schema(ViewEntryRow)],
    ([row]) =>
      Effect.sync(() => {
        const entry = ViewEntryRow.toEntry(row);
        expect([entry.seq, entry.event, entry.envelope, entry.state]).toEqual([
          row.seq,
          row.event,
          row.envelope,
          row.state,
        ]);
        expect(entry.root ?? null).toEqual(row.root);
        expect("root" in entry).toEqual(row.root !== null);
      })
  );

  it.effect.prop(
    "a stream entry row keeps its columns and carries its source event only when it stored one",
    [Arbitrary.schema(StreamEntryRow)],
    ([row]) =>
      Effect.sync(() => {
        const entry = StreamEntryRow.toEntry(row);
        expect([entry.seq, entry.event, entry.envelope]).toEqual([row.seq, row.event, row.envelope]);
        expect(entry.from ?? null).toEqual(row.appended_for);
        expect("from" in entry).toEqual(row.appended_for !== null);
      })
  );
});
