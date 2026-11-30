import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Account, AccountQuery, Accounts } from "@/core/account";
import { AccountsLayer } from "@/core/account.layer";
import { Account as Seen } from "@/core/content";
import { decodeRows, LibraryDatabase } from "@/core/database";
import { CollectionLocator, CollectionLocatorFromUrl } from "@/core/locator";
import { DatabaseMemory } from "./store.layer.ts";

const handle = Identifier.NormalizedHandle.make;

const byId = (id: string, name?: string, seenHandle?: string) =>
  Seen.cases.id.make({ id, handle: O.fromUndefinedOr(seenHandle), name: O.fromUndefinedOr(name) });

const byHandle = (seenHandle: string) => Seen.cases.handle.make({ handle: seenHandle });

const locator = flow(S.decodeUnknownOption(CollectionLocator), O.getOrThrow);

const fromUrl = flow(S.decodeUnknownOption(CollectionLocatorFromUrl), O.getOrThrow);

const store = Layer.provideMerge(AccountsLayer, DatabaseMemory);

const history = Effect.gen(function* () {
  const { sql } = yield* LibraryDatabase;
  return yield* decodeRows(S.Struct({ account: S.String, handle: S.String }))(
    sql`SELECT account, handle FROM account_handles ORDER BY rowid`
  );
});

describe("Accounts.observe", () => {
  it.layer(store, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("creates an account the first time an id is seen and finds it the next time", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const first = yield* accounts.observe("instagram", byId("25025320", "Example", "Example"));
        const again = yield* accounts.observe("instagram", byId("25025320"));
        deepStrictEqual(again.id, first.id);
        assertSome(Account.handle(again), handle("example"));
        assertSome(again.displayName, "Example");
        strictEqual(first.id, "party-acct:instagram:1");
      })
    );

    it.effect("records a handle change when a known id arrives with a new handle", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const before = yield* accounts.observe("instagram", byId("42", undefined, "before"));
        const after = yield* accounts.observe("instagram", byId("42", undefined, "after"));
        deepStrictEqual(after.id, before.id);
        assertSome(Account.handle(after), handle("after"));
        const handles = yield* history;
        deepStrictEqual(handles, [{ account: before.id, handle: "before" }]);
        const found = yield* accounts.observe("instagram", byHandle("after"));
        deepStrictEqual(found.id, before.id);
      })
    );

    it.effect("upgrades an account held only by handle once its id is seen", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const named = yield* accounts.observe("instagram", byHandle("friend"));
        assertNone(Account.native(named));
        const keyed = yield* accounts.observe("instagram", byId("77", "Friend", "friend"));
        deepStrictEqual(keyed.id, named.id);
        assertSome(Account.native(keyed), Identifier.IdentifierValue.make("77"));
        assertSome(keyed.displayName, "Friend");
      })
    );

    it.effect("takes a handle from an account that was renamed away and keeps its history", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const old = yield* accounts.observe("instagram", byId("1", undefined, "shared"));
        const taker = yield* accounts.observe("instagram", byId("2", undefined, "shared"));
        expect(taker.id).not.toBe(old.id);
        const released = yield* accounts.get(old.id);
        assertNone(Account.handle(released));
        assertSome(Account.native(released), Identifier.IdentifierValue.make("1"));
        const handles = yield* history;
        deepStrictEqual(handles, [{ account: old.id, handle: "shared" }]);
      })
    );

    it.effect("folds an account held only by a handle into the known id that takes that handle", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const { sql } = yield* LibraryDatabase;
        const known = yield* accounts.observe("instagram", byId("1", undefined, "old"));
        const mentioned = yield* accounts.observe("instagram", byHandle("new"));
        yield* sql`INSERT INTO slot_tags (post, ordinal, position, account) VALUES (${"post:1"}, 0, 0,${mentioned.id})`;
        const renamed = yield* accounts.observe("instagram", byId("1", undefined, "new"));
        deepStrictEqual(renamed.id, known.id);
        assertSome(Account.handle(renamed), handle("new"));
        const gone = yield* Effect.flip(accounts.get(mentioned.id));
        strictEqual(gone._tag, "AccountNotFound");
        const again = yield* accounts.observe("instagram", byHandle("new"));
        deepStrictEqual(again.id, known.id);
        const tags = yield* decodeRows(S.Struct({ account: S.String }))(sql`SELECT account FROM slot_tags`);
        deepStrictEqual(tags, [{ account: known.id }]);
        const handles = yield* history;
        deepStrictEqual(handles, [{ account: known.id, handle: "old" }]);
      })
    );

    it.effect("keeps a confirmed link when the folded account and the known one link to the same party", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const { sql } = yield* LibraryDatabase;
        const known = yield* accounts.observe("instagram", byId("1", undefined, "old"));
        const mentioned = yield* accounts.observe("instagram", byHandle("new"));
        yield* sql`INSERT INTO links (party, account, confirmed, body) VALUES (7, ${known.id}, 0, ${"suggested"})`;
        yield* sql`INSERT INTO links (party, account, confirmed, body) VALUES (7, ${mentioned.id}, 1, ${"declared"})`;
        yield* accounts.observe("instagram", byId("1", undefined, "new"));
        const links = yield* decodeRows(S.Struct({ account: S.String, confirmed: S.Finite, body: S.String }))(
          sql`SELECT account, confirmed, body FROM links`
        );
        deepStrictEqual(links, [{ account: known.id, confirmed: 1, body: "declared" }]);
      })
    );

    it.effect("keeps a display name that an observation leaves empty", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        yield* accounts.observe("x", byId("9", "Jack", "jack"));
        const later = yield* accounts.observe("x", byId("9", "", "jack"));
        assertSome(later.displayName, "Jack");
      })
    );

    it.effect("finds a handle-keyed account again by its handle and renames its display", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const first = yield* accounts.observe("vsco", byHandle("Studio"));
        const named = yield* accounts.observe(
          "vsco",
          Seen.cases.handle.make({ handle: "studio", name: O.some("Studio") })
        );
        deepStrictEqual(named.id, first.id);
        assertSome(named.displayName, "Studio");
      })
    );

    it.effect("refuses a handle that does not normalise", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const error = yield* Effect.flip(accounts.observe("x", byHandle("   ")));
        strictEqual(error._tag, "AccountUnresolved");
      })
    );

    it.effect("refuses an id that does not normalise", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const error = yield* Effect.flip(accounts.observe("x", byId("  ")));
        strictEqual(error._tag, "AccountUnresolved");
      })
    );
  });
});

describe("Accounts.recordHandleChange", () => {
  it.layer(store, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("renames a held account and fails for an unknown one", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const held = yield* accounts.observe("tiktok", byHandle("old"));
        const renamed = yield* accounts.recordHandleChange(held.id, handle("new"));
        assertSome(Account.handle(renamed), handle("new"));
        const same = yield* accounts.recordHandleChange(held.id, handle("new"));
        deepStrictEqual(same, renamed);
        const missing = yield* Effect.flip(
          accounts.recordHandleChange(Ids.AccountId.make("party-acct:x:99"), handle("a"))
        );
        strictEqual(missing._tag, "AccountNotFound");
      })
    );
  });
});

describe("Accounts.resolve", () => {
  it.layer(store, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("resolves a listing URL to the account it belongs to", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const account = yield* accounts.resolve(
          AccountQuery.cases.url.make({ locator: locator({ platform: "instagram", target: "/Example/tagged" }) })
        );
        assertSome(Account.handle(account), handle("example"));
        strictEqual(account.platform, "instagram");
      })
    );

    it.effect("resolves a URL that keys the account by id", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const account = yield* accounts.resolve(
          AccountQuery.cases.url.make({ locator: locator({ platform: "facebook", target: "/profile.php?id=100" }) })
        );
        assertSome(Account.native(account), Identifier.IdentifierValue.make("100"));
      })
    );

    it.effect("refuses a URL that names no account", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const error = yield* Effect.flip(
          accounts.resolve(AccountQuery.cases.url.make({ locator: fromUrl("https://www.youtube.com/user/schafer5") }))
        );
        strictEqual(error._tag, "AccountUnresolved");
      })
    );

    it.effect("resolves a handle the operator typed", () =>
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const account = yield* accounts.resolve(
          AccountQuery.cases.handle.make({ platform: "threads", handle: handle("someone") })
        );
        const again = yield* accounts.get(account.id);
        deepStrictEqual(again, account);
      })
    );
  });
});
