/**
 * The Postgres stream store, mirroring `Domain.InMemory`'s: one writer per
 * key, writes admitted by `admitStreamWrite` (a write from an older writer
 * generation, a repeat within one, or a rebuilt writer's replay of a root an
 * earlier generation handled is dropped), and entries carry the envelope
 * InMemory stamps: id (the key), stream, seq, at and commandId, with no
 * correlation id, plus the source event they were appended for.
 */
import { admitStreamWrite, advanceStreamMeta } from "@alchemy.run/domain/InMemory";
import { emptyStreamMeta } from "@alchemy.run/domain/Platform";
import { A, O } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { encodeJson, StreamEntryRow, StreamMetaJson } from "../AlchemyPostgres.schema.ts";
import { inListRange, orDieAs, rowsOf } from "./host.ts";
import type * as DomainPlatform from "@alchemy.run/domain/Platform";
import type * as DomainStream from "@alchemy.run/domain/Stream";
import type { HostContext } from "./host.ts";

const decodeMeta = rowsOf(S.Struct({ meta: StreamMetaJson }));
const decodeEntries = rowsOf(StreamEntryRow);

const checkpointsEqual = S.toEquivalence(S.Record(S.String, S.Finite));

/** Host one stream. */
export const makeStreamStore = (ctx: HostContext) => (_definition: DomainStream.Any, kit: DomainPlatform.StreamKit) =>
  Effect.sync((): DomainPlatform.StreamStore => {
    const { modelName, sql, tables } = ctx;
    const name = kit.name;
    const orDie = orDieAs("append")(tables.streamKey);
    const lockOf = (key: string) => `stream:${name}/${key}`;

    const metaOf = (key: string) =>
      sql`SELECT meta FROM ${sql(tables.streamKey)} WHERE model = ${modelName} AND stream = ${name} AND key = ${key}`.pipe(
        Effect.flatMap(decodeMeta),
        Effect.map((rows) =>
          O.match(A.head(rows), {
            onNone: (): DomainPlatform.StreamMeta => emptyStreamMeta,
            onSome: ({ meta }) => meta,
          })
        ),
        orDie
      );
    const saveMeta = (key: string, meta: DomainPlatform.StreamMeta) =>
      Effect.flatMap(
        encodeJson(meta),
        (json) => sql`INSERT INTO ${sql(tables.streamKey)} (model, stream, key, meta)
          VALUES (${modelName}, ${name}, ${key}, ${json}::jsonb)
          ON CONFLICT (model, stream, key) DO UPDATE SET meta = EXCLUDED.meta`
      );
    const entriesIn = (key: string, range: DomainPlatform.ListRange | undefined) =>
      sql`SELECT seq, event, envelope, appended_for FROM ${sql(tables.streamEntry)}
        WHERE model = ${modelName} AND stream = ${name} AND key = ${key} ${inListRange(sql)(range)}`.pipe(
        Effect.flatMap(decodeEntries),
        Effect.map(A.map(StreamEntryRow.toEntry)),
        orDie
      );
    const entriesAfter = (key: string, after: number) => entriesIn(key, { after });

    return {
      append: (key, write) =>
        ctx
          .exclusive(lockOf(key))(
            Effect.gen(function* () {
              const before = yield* metaOf(key);
              const { appends, meta } = admitStreamWrite(before, write);
              if (!appends) {
                if (meta !== before) yield* saveMeta(key, meta);
                return;
              }
              const appendedFor = yield* encodeJson({ source: write.source, seq: write.sourceSeq });
              yield* Effect.forEach(
                write.events,
                Effect.fnUntraced(function* (event, index) {
                  const seq = meta.seq + index + 1;
                  const envelope: DomainPlatform.EnvelopeJson = {
                    id: key,
                    stream: `${name}/${key}`,
                    seq,
                    at: write.at,
                    commandId: write.commandId,
                  };
                  const encodedEvent = yield* encodeJson(event);
                  const encodedEnvelope = yield* encodeJson(envelope);
                  yield* sql`INSERT INTO ${sql(tables.streamEntry)} (model, stream, key, seq, event, envelope, appended_for)
                      VALUES (${modelName}, ${name}, ${key}, ${seq}, ${encodedEvent}::jsonb, ${encodedEnvelope}::jsonb,
                        ${appendedFor}::jsonb)`;
                }),
                { concurrency: 1, discard: true }
              );
              yield* saveMeta(key, { ...meta, seq: meta.seq + A.length(write.events) });
            })
          )
          .pipe(orDie),
      advance: (key, handled) =>
        ctx
          .exclusive(lockOf(key))(
            Effect.flatMap(metaOf(key), (meta) => saveMeta(key, advanceStreamMeta(meta, handled)))
          )
          .pipe(orDie),
      read: metaOf,
      changes: (key) =>
        Stream.fromEffectSchedule(metaOf(key), Schedule.spaced(ctx.poll)).pipe(
          Stream.changesWith(
            (left, right) =>
              left.seq === right.seq &&
              left.origin[0] === right.origin[0] &&
              left.origin[1] === right.origin[1] &&
              left.generation === right.generation &&
              checkpointsEqual(left.checkpoints, right.checkpoints)
          )
        ),
      list: entriesIn,
      tail: (key, after) =>
        ctx.pollTail(
          (last) => entriesAfter(key, last),
          ({ seq }) => seq
        )(after),
    };
  });
