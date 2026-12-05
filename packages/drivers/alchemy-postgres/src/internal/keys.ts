/**
 * The Postgres host key store: a Vault's keys in the driver's own `host_key`
 * table, one row per subject, apart from every model's storage, as
 * `Domain.SqlKeyStore` keeps them.
 */
import { VaultError } from "@alchemy.run/domain/VaultError";
import { A, O } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { rowsOf } from "./host.ts";
import type { KeyStore } from "@alchemy.run/domain/KeyStore";
import type { AlchemyPostgresTables } from "../AlchemyPostgres.schema.ts";

const KeyRow = S.Struct({ key: S.String });
const decodeKeys = rowsOf(KeyRow);
const decodeStoredKey = S.decodeUnknownEffect(S.Tuple([KeyRow]));

const storedKey = ([row]: readonly [{ readonly key: string }]) => row.key;

const firstKey = (rows: ReadonlyArray<{ readonly key: string }>): O.Option<string> =>
  O.map(A.head(rows), ({ key }) => key);

const failedFor =
  (subject: string) =>
  (cause: { readonly message: string }): VaultError =>
    VaultError.make({ subject, reason: cause.message });

/** The key store over the driver's `host_key` table, on the ambient `SqlClient`. */
export const makeKeyStore = Effect.fnUntraced(function* (tables: AlchemyPostgresTables) {
  const sql = yield* SqlClient.SqlClient;
  const get = (subject: string) =>
    sql`SELECT key FROM ${sql(tables.hostKey)} WHERE subject = ${subject}`.pipe(
      Effect.flatMap(decodeKeys),
      Effect.mapBoth({ onFailure: failedFor(subject), onSuccess: firstKey })
    );
  const store: KeyStore["Service"] = {
    get,
    create: (subject, key) =>
      sql`INSERT INTO ${sql(tables.hostKey)} (subject, key) VALUES (${subject}, ${key})
        ON CONFLICT (subject) DO UPDATE SET key = ${sql(tables.hostKey)}.key
        RETURNING key`.pipe(
        Effect.flatMap(decodeStoredKey),
        Effect.mapBoth({ onFailure: failedFor(subject), onSuccess: storedKey })
      ),
    delete: (subject) =>
      sql`DELETE FROM ${sql(tables.hostKey)} WHERE subject = ${subject}`.pipe(
        Effect.asVoid,
        Effect.mapError(failedFor(subject))
      ),
  };
  return store;
});
