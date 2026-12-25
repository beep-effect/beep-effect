import * as Pglite from "@beep/pglite";
import { it } from "@beep/test-runner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

const makePersistentLayer = (dataDir: string) => Pglite.makeLayer({ dataDir, relaxedDurability: true });

const PersistentTestServices = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const createTableAndInsert = Effect.fnUntraced(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();

  yield* sql`
    CREATE TABLE persistent_notes (
      id SERIAL PRIMARY KEY,
      body TEXT NOT NULL
    )
  `;
  yield* sql`
    INSERT INTO persistent_notes (body)
    VALUES ('durable hello')
  `;
});

const readPersistentBodies = Effect.fnUntraced(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const rows = yield* SqlSchema.findAll({
    Request: S.Void,
    Result: S.Struct({ body: S.String }),
    execute: () => sql`
      SELECT body
      FROM persistent_notes
      ORDER BY id ASC
    `,
  })();

  return A.map(rows, (row) => row.body);
});

it.layer(PersistentTestServices, { timeout: "30 seconds" })("PgliteClient (file-backed)", (it) => {
  it.effect(
    "persists rows across closing and reopening the same dataDir",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "beep-pglite-persistent-" });
      const dataDir = path.join(tempDir, "pgdata");
      const layer = makePersistentLayer(dataDir);

      yield* Effect.log("PGlite persistence phase: create and insert within first database lifetime");
      yield* Effect.scoped(
        Effect.gen(function* () {
          const context = yield* Layer.build(layer);
          yield* createTableAndInsert().pipe(Effect.provide(context));
        })
      );
      yield* Effect.log("PGlite persistence phase: first database closed; reopen and read");
      const bodies = yield* Effect.scoped(
        Effect.gen(function* () {
          const context = yield* Layer.build(layer);
          return yield* readPersistentBodies().pipe(Effect.provide(context));
        })
      );
      yield* Effect.log("PGlite persistence phase: reopened database closed; verify durable rows");

      expect(bodies).toEqual(["durable hello"]);
    })
  );
});
