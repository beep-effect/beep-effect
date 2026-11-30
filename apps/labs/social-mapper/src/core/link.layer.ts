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
import { decodeRows, LibraryDatabase, stored } from "./database.ts";
import {
  AccountClaimed,
  AccountLink,
  LinkBasis,
  LinkNotFound,
  LinkSettled,
  Links,
  SuggestionStanding,
} from "./link.ts";
import { PartyNotFound } from "./party.ts";
import type { OutboundLink } from "./link.ts";

const LinkRow = S.Struct({ party: PartyId, account: Ids.AccountId, basis: S.fromJsonString(LinkBasis) });

const AccountRow = S.Struct({ body: S.fromJsonString(Account) });

const HolderRow = S.Struct({ party: PartyId });

const encodeBasis = S.encodeEffect(S.fromJsonString(LinkBasis));

/**
 * **Details**
 *
 * A link is a row of `links` keyed by party and account, holding its encoded
 * basis and a `confirmed` flag that a partial unique index on the account
 * reads: an account is confirmed for at most one party, and a second claim
 * fails with `AccountClaimed` before it reaches the index. A suggestion for a
 * pair that is already linked, whatever the basis or answer, returns the
 * existing link, so a dismissed suggestion is never raised again.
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

    const requireParty = Effect.fn("Links.requireParty")(function* (party: PartyId) {
      const rows = yield* holders(sql`SELECT id AS party FROM parties WHERE id = ${party}`);
      return yield* Effect.fromOption(A.head(rows)).pipe(Effect.mapError(() => PartyNotFound.make({ party })));
    });

    const requireAccount = Effect.fn("Links.requireAccount")(function* (account: Ids.AccountId) {
      const rows = yield* decodeRows(AccountRow)(sql`SELECT body FROM accounts WHERE id = ${account}`);
      return yield* Effect.fromOption(A.head(rows)).pipe(Effect.mapError(() => AccountNotFound.make({ account })));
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
      const current = yield* claimant(account);
      const holder = O.filter(current, (other) => !PartyId.equivalence(other, party));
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

    const declare = Effect.fn("Links.declare")(function* (party: PartyId, account: Ids.AccountId) {
      return yield* transaction(
        Effect.gen(function* () {
          yield* requireParty(party);
          yield* requireAccount(account);
          yield* unclaimed(party, account);
          const at = yield* DateTime.now;
          return yield* write(AccountLink.make({ party, account, basis: LinkBasis.cases.declared.make({ at }) }));
        })
      );
    });

    const suggest = Effect.fn("Links.suggest")(function* (party: PartyId, account: Ids.AccountId, from: OutboundLink) {
      return yield* transaction(
        Effect.gen(function* () {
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
      account: Ids.AccountId,
      settle: (link: AccountLink, at: DateTime.Utc) => O.Option<AccountLink>
    ) {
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
          yield* unclaimed(party, account);
          return yield* write(link);
        })
      );
    });

    const dismiss = Effect.fn("Links.dismiss")(function* (party: PartyId, account: Ids.AccountId) {
      return yield* transaction(Effect.flatMap(answer(party, account, AccountLink.dismiss), write));
    });

    const unlink = Effect.fn("Links.unlink")(function* (party: PartyId, account: Ids.AccountId) {
      yield* transaction(
        Effect.gen(function* () {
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

    const partyOf = (account: Ids.AccountId) => claimant(account);

    return { declare, suggest, confirm, dismiss, unlink, accountsOf, partyOf };
  })
);
