/**
 * The `Accounts` store over the party-model database.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  Account,
  AccountIdentity,
  AccountNotFound,
  AccountQuery,
  Accounts,
  AccountUnresolved,
  HandleTaken,
} from "./account.ts";
import { Account as SeenAccount } from "./content.ts";
import { decodeRows, firstRow, LibraryDatabase, stored } from "./database.ts";
import { owner } from "./locator.ts";
import { StorageFailed } from "./storage.ts";
import type { Platform } from "./locator.ts";

const Body = S.Struct({ body: S.fromJsonString(Account) });

const Seq = S.Struct({ seq: S.Int });

const pending = "party-acct:pending";

const encodeBody = S.encodeEffect(S.fromJsonString(Account));

const sameHandle = O.makeEquivalence(Str.Equivalence);

const sameName = O.makeEquivalence(Str.Equivalence);

const unresolved = (platform: Platform, detail: string) => AccountUnresolved.make({ platform, detail });

const handleFrom = (platform: Platform) =>
  flow(
    Identifier.normalizeUsernameHandle,
    Effect.flatMap(S.decodeUnknownEffect(Identifier.NormalizedHandle)),
    Effect.mapError(({ message }) => unresolved(platform, message))
  );

const nativeFrom = (platform: Platform) =>
  flow(
    Identifier.normalizeText,
    Effect.flatMap(S.decodeUnknownEffect(Identifier.IdentifierValue)),
    Effect.mapError(({ message }) => unresolved(platform, message))
  );

const readSeen = S.decodeUnknownEffect(SeenAccount);

const withName = (account: Account, displayName: O.Option<string>): Account =>
  Account.make({ id: account.id, platform: account.platform, identity: account.identity, displayName });

/**
 * **Details**
 *
 * Accounts live in the `accounts` table, keyed by the lab's own id
 * (`party-acct:<platform>:<n>`) with unique indexes on (platform, native id)
 * and (platform, handle). An observation carrying an id finds the account by
 * that id first, then adopts an account held only by the same handle; a
 * handle another natively keyed account still holds is taken from it, since
 * that account was renamed away, and an account held only by that handle is
 * folded into the natively keyed one, which takes over its posts, tags,
 * links and surfaces. Every replaced handle is kept in
 * `account_handles` with the instant it stopped applying. Each call runs in
 * one transaction.
 *
 * The number in an id comes from an `AUTOINCREMENT` sequence, so an id is
 * never handed out again after its account is folded away. A fold leaves the
 * absorbed id in `account_aliases`, which `get` follows; rewrites the id
 * inside suggestion bases and stored surface keys; and, where the survivor is
 * confirmed for another party, keeps the absorbed account's confirmed claim
 * in `displaced_links` while the survivor's link stands. A handle-only
 * account renamed onto a handle another account holds fails with
 * `HandleTaken`.
 *
 * **Example** (Provide the account store)
 *
 * ```ts import.meta.vitest name="Provide the account store"
 * import { AccountsLayer } from "@/core/account.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(AccountsLayer) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const AccountsLayer: Layer.Layer<Accounts, never, LibraryDatabase> = Layer.effect(
  Accounts,
  Effect.gen(function* () {
    const { sql, transaction } = yield* LibraryDatabase;
    const bodies = decodeRows(Body);
    const first = <R>(rows: Effect.Effect<ReadonlyArray<unknown>, { readonly message: string }, R>) =>
      Effect.map(
        bodies(rows),
        flow(
          A.head,
          O.map(({ body }) => body)
        )
      );

    const byId = (id: Ids.AccountId) =>
      first(
        sql`SELECT body FROM accounts
          WHERE id = COALESCE((SELECT account FROM account_aliases WHERE alias = ${id}), ${id})`
      );
    const byNative = (platform: Platform, native: Identifier.IdentifierValue) =>
      first(sql`SELECT body FROM accounts WHERE platform = ${platform} AND native = ${native}`);
    const byHandle = (platform: Platform, handle: Identifier.NormalizedHandle) =>
      first(sql`SELECT body FROM accounts WHERE platform = ${platform} AND handle = ${handle}`);

    const write = Effect.fn("Accounts.write")(function* (account: Account) {
      const body = yield* stored(encodeBody(account));
      yield* stored(
        sql`UPDATE accounts SET native = ${O.getOrNull(Account.native(account))}, handle = ${O.getOrNull(
          Account.handle(account)
        )}, body = ${body} WHERE id = ${account.id}`
      );
      return account;
    });

    const create = Effect.fn("Accounts.create")(function* (platform: Platform, identity: AccountIdentity) {
      const allocated = yield* decodeRows(Seq)(
        sql`INSERT INTO accounts (id, platform, body) VALUES (${pending}, ${platform}, ${pending}) RETURNING seq`
      );
      const { seq } = yield* firstRow(() => StorageFailed.make({ detail: "No account sequence was allocated." }))(
        allocated
      );
      const account = Account.make({ id: Ids.AccountId.make(`party-acct:${platform}:${seq}`), platform, identity });
      const body = yield* stored(encodeBody(account));
      yield* stored(
        sql`UPDATE accounts SET id = ${account.id}, native = ${O.getOrNull(Account.native(account))},
            handle = ${O.getOrNull(Account.handle(account))}, body = ${body}
          WHERE seq = ${seq}`
      );
      return account;
    });

    const retire = Effect.fn("Accounts.retire")(function* (
      account: Ids.AccountId,
      handle: Identifier.NormalizedHandle
    ) {
      const until = yield* Clock.currentTimeMillis;
      yield* stored(sql`INSERT INTO account_handles (account, handle, until) VALUES (${account}, ${handle}, ${until})`);
    });

    const absorb = Effect.fn("Accounts.absorb")(function* (from: Ids.AccountId, into: Ids.AccountId) {
      const at = yield* Clock.currentTimeMillis;
      yield* stored(
        sql`INSERT INTO account_aliases (alias, account) VALUES (${from}, ${into})
          ON CONFLICT (alias) DO UPDATE SET account = excluded.account`
      );
      yield* stored(sql`UPDATE account_aliases SET account = ${into} WHERE account = ${from}`);
      yield* stored(
        sql`UPDATE links SET body = json_set(body, '$.from.account', ${into})
          WHERE CASE WHEN json_valid(body) THEN json_extract(body, '$.from.account') = ${from} ELSE 0 END`
      );
      yield* stored(
        sql`UPDATE displaced_links SET body = json_set(body, '$.from.account', ${into})
          WHERE CASE WHEN json_valid(body) THEN json_extract(body, '$.from.account') = ${from} ELSE 0 END`
      );
      yield* stored(sql`UPDATE displaced_links SET account = ${into} WHERE account = ${from}`);
      yield* stored(sql`UPDATE account_handles SET account = ${into} WHERE account = ${from}`);
      yield* stored(sql`UPDATE posts SET author = ${into} WHERE author = ${from}`);
      yield* stored(sql`UPDATE post_accounts SET account = ${into} WHERE account = ${from}`);
      yield* stored(sql`UPDATE slot_tags SET account = ${into} WHERE account = ${from}`);
      yield* stored(
        sql`UPDATE links SET confirmed = 1,
              body = (SELECT held.body FROM links held WHERE held.account = ${from} AND held.party = links.party)
            WHERE account = ${into} AND confirmed = 0
              AND party IN (SELECT party FROM links WHERE account = ${from} AND confirmed = 1)
              AND NOT EXISTS (SELECT 1 FROM links claim WHERE claim.account = ${into} AND claim.confirmed = 1)`
      );
      yield* stored(sql`UPDATE OR IGNORE links SET account = ${into} WHERE account = ${from}`);
      yield* stored(
        sql`INSERT INTO displaced_links (party, account, absorbed, body, at)
          SELECT party, ${into}, ${from}, body, ${at} FROM links
          WHERE account = ${from} AND confirmed = 1
            AND NOT EXISTS (
              SELECT 1 FROM links kept WHERE kept.account = ${into} AND kept.party = links.party AND kept.confirmed = 1
            )
          ORDER BY rowid`
      );
      yield* stored(sql`UPDATE OR IGNORE surfaces SET account = ${into} WHERE account = ${from}`);
      yield* stored(
        sql`UPDATE surfaces SET body = json_set(body, '$.key.account', ${into})
          WHERE account = ${into} AND json_extract(body, '$.key.account') = ${from}`
      );
      yield* stored(sql`UPDATE OR IGNORE post_surfaces SET account = ${into} WHERE account = ${from}`);
      yield* stored(sql`DELETE FROM links WHERE account = ${from}`);
      yield* stored(sql`DELETE FROM surfaces WHERE account = ${from}`);
      yield* stored(sql`DELETE FROM post_surfaces WHERE account = ${from}`);
      yield* stored(sql`DELETE FROM accounts WHERE id = ${from}`);
    });

    const release = Effect.fn("Accounts.release")(function* (
      platform: Platform,
      handle: Identifier.NormalizedHandle,
      keep: Ids.AccountId
    ) {
      const found = yield* byHandle(platform, handle);
      const holder = O.filter(found, ({ id }) => !Str.Equivalence(id, keep));
      yield* O.match(holder, {
        onNone: () => Effect.void,
        onSome: (held) =>
          O.match(Account.native(held), {
            onNone: () => absorb(held.id, keep),
            onSome: (native) =>
              Effect.andThen(
                retire(held.id, handle),
                write(
                  Account.make({
                    id: held.id,
                    platform: held.platform,
                    displayName: held.displayName,
                    identity: AccountIdentity.cases.native.make({ native }),
                  })
                )
              ),
          }),
      });
    });

    const renamed = Effect.fn("Accounts.renamed")(function* (account: Account, handle: Identifier.NormalizedHandle) {
      const previous = Account.handle(account);
      if (sameHandle(previous, O.some(handle))) {
        return account;
      }
      yield* release(account.platform, handle, account.id);
      yield* O.match(previous, { onNone: () => Effect.void, onSome: (old) => retire(account.id, old) });
      return yield* write(Account.rename(account, handle));
    });

    const named = (account: Account, name: O.Option<string>) =>
      O.isNone(name) || sameName(account.displayName, name) ? Effect.succeed(account) : write(withName(account, name));

    const adopt = Effect.fn("Accounts.adopt")(function* (
      platform: Platform,
      native: Identifier.IdentifierValue,
      handle: O.Option<Identifier.NormalizedHandle>
    ) {
      const found = yield* Effect.transposeOption(O.map(handle, (value) => byHandle(platform, value)));
      const holder = O.filter(O.flatten(found), ({ identity }) => AccountIdentity.guards.handle(identity));
      return yield* O.match(holder, {
        onNone: () => create(platform, AccountIdentity.cases.native.make({ native })),
        onSome: (held) =>
          write(
            Account.make({
              id: held.id,
              platform,
              displayName: held.displayName,
              identity: AccountIdentity.cases.native.make({ native, handle: Account.handle(held) }),
            })
          ),
      });
    });

    const observeNative = Effect.fn("Accounts.observeNative")(function* (
      platform: Platform,
      raw: string,
      rawHandle: O.Option<string>,
      name: O.Option<string>
    ) {
      const native = yield* nativeFrom(platform)(raw);
      const handle = yield* Effect.transposeOption(O.map(rawHandle, handleFrom(platform)));
      const held = yield* byNative(platform, native);
      const account = yield* O.match(held, {
        onNone: () => adopt(platform, native, handle),
        onSome: Effect.succeed,
      });
      const current = yield* O.match(handle, {
        onNone: () => Effect.succeed(account),
        onSome: (value) => renamed(account, value),
      });
      return yield* named(current, name);
    });

    const observeHandle = Effect.fn("Accounts.observeHandle")(function* (
      platform: Platform,
      raw: string,
      name: O.Option<string>
    ) {
      const handle = yield* handleFrom(platform)(raw);
      const held = yield* byHandle(platform, handle);
      const account = yield* O.match(held, {
        onNone: () => create(platform, AccountIdentity.cases.handle.make({ handle })),
        onSome: Effect.succeed,
      });
      return yield* named(account, name);
    });

    const observe = Effect.fn("Accounts.observe")(function* (platform: Platform, seen: SeenAccount) {
      const name = O.filter(seen.name, Str.isNonEmpty);
      return yield* transaction(
        SeenAccount.match(seen, {
          id: ({ id, handle }) => observeNative(platform, id, handle, name),
          handle: ({ handle }) => observeHandle(platform, handle, name),
        })
      );
    });

    const get = Effect.fn("Accounts.get")(function* (account: Ids.AccountId) {
      const held = yield* byId(account);
      return yield* Effect.fromOption(held).pipe(Effect.mapError(() => AccountNotFound.make({ account })));
    });

    const resolve = Effect.fn("Accounts.resolve")(function* (query: AccountQuery) {
      return yield* AccountQuery.match(query, {
        handle: ({ platform, handle }) => observe(platform, SeenAccount.cases.handle.make({ handle })),
        url: ({ locator }) =>
          O.match(owner(locator), {
            onNone: () => Effect.fail(unresolved(locator.platform, "The URL names no account the lab can key.")),
            onSome: (reference) =>
              readSeen(reference).pipe(
                Effect.mapError(({ message }) => unresolved(locator.platform, message)),
                Effect.flatMap((seen) => observe(locator.platform, seen))
              ),
          }),
      });
    });

    const vacant = Effect.fn("Accounts.vacant")(function* (account: Account, handle: Identifier.NormalizedHandle) {
      const found = yield* byHandle(account.platform, handle);
      const blocking = O.filter(
        found,
        ({ id }) => !Str.Equivalence(id, account.id) && O.isNone(Account.native(account))
      );
      return yield* O.match(blocking, {
        onNone: () => Effect.void,
        onSome: (holder) => Effect.fail(HandleTaken.make({ account: account.id, handle, holder: holder.id })),
      });
    });

    const recordHandleChange = Effect.fn("Accounts.recordHandleChange")(function* (
      account: Ids.AccountId,
      handle: Identifier.NormalizedHandle
    ) {
      return yield* transaction(
        Effect.gen(function* () {
          const held = yield* get(account);
          yield* vacant(held, handle);
          return yield* renamed(held, handle);
        })
      );
    });

    return { observe, resolve, get, recordHandleChange };
  })
);
