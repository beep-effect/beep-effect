import * as Ids from "@beep/party-domain/Ids";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as O from "effect/Option";
import { Accounts } from "@/core/account";
import { AssetOrigin, Assets } from "@/core/asset";
import { Account as Seen } from "@/core/content";
import { AccountLink, LinkBasis, Links, OutboundLink } from "@/core/link";
import { Parties, PartyDraft, PartyProfile } from "@/core/party";
import { looks, png, TempStore } from "./store.layer.ts";

const party = Effect.fn("party")(function* (label: string) {
  const assets = yield* Assets;
  const parties = yield* Parties;
  const { asset } = yield* assets.ingest(png(1, looks.flat), AssetOrigin.cases.upload.make({}));
  const created = yield* parties.create(PartyDraft.cases.Person.make({ label }), asset.id);
  return PartyProfile.id(created);
});

const account = Effect.fn("account")(function* (handle: string) {
  const accounts = yield* Accounts;
  const { id } = yield* accounts.observe("instagram", Seen.cases.handle.make({ handle }));
  return id;
});

const missingAccount = Ids.AccountId.make("party-acct:instagram:99");

describe("Links", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("declares an account as a party's and reads it back both ways", () =>
      Effect.gen(function* () {
        const links = yield* Links;
        const dana = yield* party("Dana");
        const held = yield* account("dana");
        const link = yield* links.declare(dana, held);
        assertTrue(AccountLink.confirmed(link));
        const owned = yield* links.accountsOf(dana);
        deepStrictEqual(
          A.map(owned, ({ id }) => id),
          [held]
        );
        const owner = yield* links.partyOf(held);
        assertSome(owner, dana);
        const again = yield* links.declare(dana, held);
        strictEqual(again.party, dana);
      })
    );

    it.effect("lets an account belong to one confirmed party only", () =>
      Effect.gen(function* () {
        const links = yield* Links;
        const dana = yield* party("Dana");
        const lee = yield* party("Lee");
        const held = yield* account("shared");
        yield* links.declare(dana, held);
        const declared = yield* Effect.flip(links.declare(lee, held));
        deepStrictEqual(declared._tag, "AccountClaimed");
        const from = OutboundLink.make({ account: held, url: new URL("https://example.com") });
        yield* links.suggest(lee, held, from);
        const confirmed = yield* Effect.flip(links.confirm(lee, held));
        strictEqual(confirmed._tag, "AccountClaimed");
      })
    );

    it.effect("suggests once, then confirms or dismisses, and never raises a dismissed suggestion again", () =>
      Effect.gen(function* () {
        const links = yield* Links;
        const dana = yield* party("Dana");
        const first = yield* account("first");
        const second = yield* account("second");
        const from = OutboundLink.make({ account: first, url: new URL("https://example.com/link") });
        const proposed = yield* links.suggest(dana, first, from);
        assertTrue(AccountLink.proposed(proposed));
        const pending = yield* links.partyOf(first);
        assertNone(pending);
        const kept = yield* links.confirm(dana, first);
        assertTrue(AccountLink.confirmed(kept));
        strictEqual((yield* Effect.flip(links.confirm(dana, first)))._tag, "LinkSettled");
        yield* links.suggest(dana, second, from);
        const dismissed = yield* links.dismiss(dana, second);
        strictEqual(AccountLink.confirmed(dismissed), false);
        const repeat = yield* links.suggest(dana, second, from);
        deepStrictEqual(repeat, dismissed);
        strictEqual((yield* Effect.flip(links.dismiss(dana, second)))._tag, "LinkSettled");
      })
    );

    it.effect("unlinks a link and reports every missing party, account and link", () =>
      Effect.gen(function* () {
        const links = yield* Links;
        const dana = yield* party("Dana");
        const held = yield* account("dana");
        yield* links.declare(dana, held);
        yield* links.unlink(dana, held);
        const unowned = yield* links.partyOf(held);
        assertNone(unowned);
        const from = OutboundLink.make({ account: held, url: new URL("https://example.com") });
        strictEqual((yield* Effect.flip(links.unlink(dana, held)))._tag, "LinkNotFound");
        strictEqual((yield* Effect.flip(links.confirm(dana, held)))._tag, "LinkNotFound");
        strictEqual((yield* Effect.flip(links.dismiss(dana, held)))._tag, "LinkNotFound");
        strictEqual((yield* Effect.flip(links.declare(PartyId.make(9), held)))._tag, "PartyNotFound");
        strictEqual((yield* Effect.flip(links.declare(dana, missingAccount)))._tag, "AccountNotFound");
        strictEqual((yield* Effect.flip(links.suggest(PartyId.make(9), held, from)))._tag, "PartyNotFound");
        strictEqual((yield* Effect.flip(links.suggest(dana, missingAccount, from)))._tag, "AccountNotFound");
        strictEqual((yield* Effect.flip(links.accountsOf(PartyId.make(9))))._tag, "PartyNotFound");
      })
    );

    it.effect("lists every link of a party with its account, suggestions in every standing included", () =>
      Effect.gen(function* () {
        const links = yield* Links;
        const dana = yield* party("Dana");
        const declared = yield* account("dana");
        const proposed = yield* account("maybe");
        const dismissed = yield* account("nope");
        yield* links.declare(dana, declared);
        const from = OutboundLink.make({ account: declared, url: new URL("https://example.com/bio") });
        yield* links.suggest(dana, proposed, from);
        yield* links.suggest(dana, dismissed, from);
        yield* links.dismiss(dana, dismissed);
        const listed = yield* links.linksOf(dana);
        deepStrictEqual(
          A.map(listed, ({ account: held, link }) => [
            held.id,
            AccountLink.confirmed(link),
            AccountLink.proposed(link),
            link.basis.basis,
          ]),
          [
            [declared, true, false, "declared"],
            [proposed, false, true, "suggested"],
            [dismissed, false, false, "suggested"],
          ]
        );
        assertTrue(A.every(listed, ({ link }) => Equal.equals(link.party, dana)));
        strictEqual((yield* Effect.flip(links.linksOf(PartyId.make(9))))._tag, "PartyNotFound");
        const lee = yield* party("Lee");
        const none = yield* links.linksOf(lee);
        deepStrictEqual(none, []);
      })
    );

    it.effect("lists the claim a fold displaced and answers for the absorbed id through the survivor", () =>
      Effect.gen(function* () {
        const links = yield* Links;
        const accounts = yield* Accounts;
        const dana = yield* party("Dana");
        const lee = yield* party("Lee");
        const known = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "1", handle: O.some("old") }));
        const absorbed = yield* account("new");
        const target = yield* account("target");
        yield* links.declare(dana, known.id);
        yield* links.declare(lee, absorbed);
        const cited = OutboundLink.make({ account: absorbed, url: new URL("https://example.com/bio") });
        yield* links.suggest(lee, target, cited);
        yield* accounts.observe("instagram", Seen.cases.id.make({ id: "1", handle: O.some("new") }));
        const displaced = yield* links.displaced(absorbed);
        deepStrictEqual(
          A.map(displaced, ({ party: holder, account: survivor, absorbed: was, basis }) => [
            holder,
            survivor,
            was,
            basis.basis,
          ]),
          [[lee, known.id, absorbed, "declared"]]
        );
        const owner = yield* links.partyOf(absorbed);
        assertSome(owner, dana);
        const suggestion = yield* links.suggest(lee, target, cited);
        deepStrictEqual(
          LinkBasis.guards.suggested(suggestion.basis) ? O.some(suggestion.basis.from.account) : O.none(),
          O.some(known.id)
        );
        const none = yield* links.displaced(target);
        deepStrictEqual(none, []);
      })
    );
  });
});
