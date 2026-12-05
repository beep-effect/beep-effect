/**
 * The host key store over PGlite: the first key created for a subject wins,
 * and a store whose `host_key` table is missing fails every call with a
 * `VaultError` naming the subject.
 */
import { AlchemyPostgresConfig, AlchemyPostgresTables, migrate } from "@beep/alchemy-postgres";
import { makeKeyStore } from "@beep/alchemy-postgres/internal/keys";
import { PgliteTestLayer } from "@beep/pglite/Pglite.test-layer";
import { describe, layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";

const migrated = AlchemyPostgresConfig.make({ tablePrefix: "keys_" });
const unmigrated = AlchemyPostgresConfig.make({ tablePrefix: "keys_absent_" });

describe("host key store", () => {
  layer(PgliteTestLayer.pipe(Layer.provideMerge(RuntimeContext.phantom)), { timeout: "2 minutes" })("pglite", (it) => {
    it.effect("keeps the first key created for a subject until it is deleted", () =>
      Effect.gen(function* () {
        yield* migrate(migrated);
        const store = yield* makeKeyStore(AlchemyPostgresTables.of(migrated));
        const first = yield* store.create("vault/a", "key-1");
        const second = yield* store.create("vault/a", "key-2");
        const stored = yield* store.get("vault/a");
        yield* store.delete("vault/a");
        const deleted = yield* store.get("vault/a");
        deepStrictEqual([first, second, stored, deleted], ["key-1", "key-1", O.some("key-1"), O.none()]);
      })
    );

    it.effect("fails every call with a VaultError for the subject when the table is missing", () =>
      Effect.gen(function* () {
        const store = yield* makeKeyStore(AlchemyPostgresTables.of(unmigrated));
        const subjects = yield* Effect.forEach(
          [store.get("vault/b"), store.create("vault/b", "key-1"), store.delete("vault/b")],
          (call) => Effect.map(Effect.flip(call), (error) => [error._tag, error.subject]),
          { concurrency: 1 }
        );
        deepStrictEqual(subjects, [
          ["VaultError", "vault/b"],
          ["VaultError", "vault/b"],
          ["VaultError", "vault/b"],
        ]);
      })
    );
  });
});
