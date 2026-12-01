/**
 * The `Links` store over the party-model database.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Ids from "@beep/party-domain/Ids";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Account, AccountNotFound } from "./account.ts";
import { decodeRows, firstRow, LibraryDatabase, stored, survivor } from "./database.ts";
import {
  AccountClaimed,
  AccountLink,
  DisplacedLink,
  LinkBasis,
  LinkedAccount,
  LinkNotFound,
  LinkSettled,
  Links,
  OutboundLink,
  SuggestionStanding,
} from "./link.ts";
import { PartyNotFound } from "./party.ts";

const LinkRow = S.Struct({ party: PartyId, account: Ids.AccountId, basis: S.fromJsonString(LinkBasis) });

const AccountRow = S.Struct({ body: S.fromJsonString(Account) });

const LinkedRow = S.Struct({
  party: PartyId,
  account: Ids.AccountId,
  basis: S.fromJsonString(LinkBasis),
  body: S.fromJsonString(Account),
});

const HolderRow = S.Struct({ party: PartyId });

const DisplacedRow = S.Struct({
  party: PartyId,
  account: Ids.AccountId,
  absorbed: Ids.AccountId,
  basis: S.fromJsonString(LinkBasis),
  at: S.DateTimeUtcFromMillis,
});

const encodeBasis = S.encodeEffect(S.fromJsonString(LinkBasis));

/**
 * **Details**
 *
 * A link is a row of `links` keyed by party and account, holding its encoded
 * basis and a `confirmed` flag that a partial unique index on the account
 * reads: an account is confirmed for at most one party, and a second claim
 * fails with `AccountClaimed` before it reaches the index. A suggestion for a
 * pair that is already linked, whatever the basis or answer, returns the
 * existing link, so a dismissed suggestion is never raised again. Every
 * account id is first followed through `account_aliases`, so an id a fold
 * absorbed acts on the account that survived it. Claims a fold displaced are
 * rows of `displaced_links`.
 *
 * **Example** (Provide the link store)
 *
 * ```ts import.meta.vitest name="Provide the link store"
 * import { LinksLayer } from "@/core/link.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(LinksLayer) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const LinksLayer: Layer.Layer<Links, never, LibraryDatabase> = Layer.effect(
  Links,
  Effect.gen(function* () {
    const { sql, transaction } = yield* LibraryDatabase;
    const linkRows = decodeRows(LinkRow);
    const holders = decodeRows(HolderRow);
    const current = survivor(sql);

    const requireParty = Effect.fn("Links.requireParty")(function* (party: PartyId) {
      const rows = yield* holders(sql`SELECT id AS party FROM parties WHERE id = ${party}`);
      return yield* firstRow(() => PartyNotFound.make({ party }))(rows);
    });

    const requireAccount = Effect.fn("Links.requireAccount")(function* (account: Ids.AccountId) {
      const rows = yield* decodeRows(AccountRow)(sql`SELECT body FROM accounts WHERE id = ${account}`);
      return yield* firstRow(() => AccountNotFound.make({ account }))(rows);
    });

    const find = Effect.fn("Links.find")(function* (party: PartyId, account: Ids.AccountId) {
      const rows = yield* linkRows(
        sql`SELECT party, account, body AS basis FROM links WHERE party = ${party} AND account = ${account}`
      );
      return O.map(A.head(rows), AccountLink.make);
    });

    const held = Effect.fn("Links.held")(function* (party: PartyId, account: Ids.AccountId) {
      const link = yield* find(party, account);
      return yield* Effect.fromOption(link).pipe(Effect.mapError(() => LinkNotFound.make({ party, account })));
    });

    const claimant = Effect.fn("Links.claimant")(function* (account: Ids.AccountId) {
      const rows = yield* holders(sql`SELECT party FROM links WHERE account = ${account} AND confirmed = 1`);
      return O.map(A.head(rows), ({ party }) => party);
    });

    const unclaimed = Effect.fn("Links.unclaimed")(function* (party: PartyId, account: Ids.AccountId) {
      const claim = yield* claimant(account);
      const holder = O.filter(claim, (other) => !PartyId.equivalence(other, party));
      return yield* O.match(holder, {
        onNone: () => Effect.void,
        onSome: (other) => Effect.fail(AccountClaimed.make({ account, holder: other })),
      });
    });

    const write = Effect.fn("Links.write")(function* (link: AccountLink) {
      const body = yield* stored(encodeBasis(link.basis));
      const confirmed = AccountLink.confirmed(link) ? 1 : 0;
      yield* stored(
        sql`INSERT INTO links (party, account, confirmed, body) VALUES (${link.party}, ${link.account}, ${confirmed}, ${body})
          ON CONFLICT (party, account) DO UPDATE SET confirmed = excluded.confirmed, body = excluded.body`
      );
      return link;
    });

    const declare = Effect.fn("Links.declare")(function* (party: PartyId, asked: Ids.AccountId) {
      return yield* transaction(
        Effect.gen(function* () {
          const account = yield* current(asked);
          yield* requireParty(party);
          yield* requireAccount(account);
          yield* unclaimed(party, account);
          const at = yield* DateTime.now;
          return yield* write(AccountLink.make({ party, account, basis: LinkBasis.cases.declared.make({ at }) }));
        })
      );
    });

    const suggest = Effect.fn("Links.suggest")(function* (party: PartyId, asked: Ids.AccountId, cited: OutboundLink) {
      return yield* transaction(
        Effect.gen(function* () {
          const account = yield* current(asked);
          const source = yield* current(cited.account);
          const from = OutboundLink.make({ account: source, url: cited.url });
          yield* requireParty(party);
          yield* requireAccount(account);
          const existing = yield* find(party, account);
          const at = yield* DateTime.now;
          return yield* O.match(existing, {
            onSome: Effect.succeed,
            onNone: () =>
              write(
                AccountLink.make({
                  party,
                  account,
                  basis: LinkBasis.cases.suggested.make({
                    from,
                    at,
                    standing: SuggestionStanding.cases.proposed.make({}),
                  }),
                })
              ),
          });
        })
      );
    });

    const answer = Effect.fn("Links.answer")(function* (
      party: PartyId,
      asked: Ids.AccountId,
      settle: (link: AccountLink, at: DateTime.Utc) => O.Option<AccountLink>
    ) {
      const account = yield* current(asked);
      const link = yield* held(party, account);
      const at = yield* DateTime.now;
      return yield* Effect.fromOption(settle(link, at)).pipe(
        Effect.mapError(() => LinkSettled.make({ party, account }))
      );
    });

    const confirm = Effect.fn("Links.confirm")(function* (party: PartyId, account: Ids.AccountId) {
      return yield* transaction(
        Effect.gen(function* () {
          const link = yield* answer(party, account, AccountLink.confirm);
          yield* unclaimed(party, link.account);
          return yield* write(link);
        })
      );
    });

    const dismiss = Effect.fn("Links.dismiss")(function* (party: PartyId, account: Ids.AccountId) {
      return yield* transaction(Effect.flatMap(answer(party, account, AccountLink.dismiss), write));
    });

    const unlink = Effect.fn("Links.unlink")(function* (party: PartyId, asked: Ids.AccountId) {
      yield* transaction(
        Effect.gen(function* () {
          const account = yield* current(asked);
          yield* held(party, account);
          yield* stored(sql`DELETE FROM links WHERE party = ${party} AND account = ${account}`);
        })
      );
    });

    const accountsOf = Effect.fn("Links.accountsOf")(function* (party: PartyId) {
      yield* requireParty(party);
      const rows = yield* decodeRows(AccountRow)(
        sql`SELECT accounts.body AS body FROM links JOIN accounts ON accounts.id = links.account
          WHERE links.party = ${party} AND links.confirmed = 1 ORDER BY accounts.seq`
      );
      return A.map(rows, ({ body }) => body);
    });

    const linksOf = Effect.fn("Links.linksOf")(function* (party: PartyId) {
      yield* requireParty(party);
      const rows = yield* decodeRows(LinkedRow)(
        sql`SELECT links.party AS party, links.account AS account, links.body AS basis, accounts.body AS body
          FROM links JOIN accounts ON accounts.id = links.account
          WHERE links.party = ${party} ORDER BY accounts.seq`
      );
      return A.map(rows, ({ account, basis, body }) =>
        LinkedAccount.make({ link: AccountLink.make({ party, account, basis }), account: body })
      );
    });

    const partyOf = Effect.fn("Links.partyOf")(function* (asked: Ids.AccountId) {
      const account = yield* current(asked);
      return yield* claimant(account);
    });

    const displaced = Effect.fn("Links.displaced")(function* (asked: Ids.AccountId) {
      const account = yield* current(asked);
      const rows = yield* decodeRows(DisplacedRow)(
        sql`SELECT party, account, absorbed, body AS basis, at FROM displaced_links
          WHERE account = ${account} ORDER BY rowid`
      );
      return A.map(rows, (row) => DisplacedLink.make(row));
    });

    return { declare, suggest, confirm, dismiss, unlink, accountsOf, linksOf, partyOf, displaced };
  })
);
