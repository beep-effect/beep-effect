import * as Ids from "@beep/party-domain/Ids";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { AccountLink, LinkBasis, OutboundLink, SuggestionStanding } from "@/core/link";

const party = PartyId.make(1);
const account = Ids.AccountId.make("party-acct:2");
const at = DateTime.makeUnsafe(0);
const later = DateTime.makeUnsafe(1000);

const suggestion = AccountLink.make({
  party,
  account,
  basis: LinkBasis.cases.suggested.make({
    from: OutboundLink.make({ account: Ids.AccountId.make("party-acct:1"), url: new URL("https://x.com/example") }),
    at,
    standing: SuggestionStanding.cases.proposed.make({}),
  }),
});

const declared = AccountLink.make({ party, account, basis: LinkBasis.cases.declared.make({ at }) });

const readLink = S.decodeUnknownOption(AccountLink);

describe("AccountLink", () => {
  it("counts a declared link as confirmed with no standing to answer", () => {
    assertTrue(AccountLink.confirmed(declared));
    assertFalse(AccountLink.proposed(declared));
  });

  it("holds a fresh suggestion as proposed and not yet confirmed", () => {
    assertTrue(AccountLink.proposed(suggestion));
    assertFalse(AccountLink.confirmed(suggestion));
  });

  it("confirms a proposed suggestion and keeps what it was suggested from", () => {
    const confirmed = AccountLink.confirm(suggestion, later);
    assertSome(O.map(confirmed, AccountLink.confirmed), true);
    assertSome(
      O.map(confirmed, ({ basis }) =>
        LinkBasis.match(basis, { declared: () => "", suggested: ({ from }) => from.url.href })
      ),
      "https://x.com/example"
    );
  });

  it("dismisses a proposed suggestion without confirming it", () => {
    const dismissed = AccountLink.dismiss(suggestion, later);
    assertSome(O.map(dismissed, AccountLink.confirmed), false);
    assertSome(O.map(dismissed, AccountLink.proposed), false);
  });

  it("answers a suggestion only once", () => {
    assertNone(O.flatMap(AccountLink.confirm(suggestion, later), (link) => AccountLink.dismiss(link, later)));
    assertNone(O.flatMap(AccountLink.dismiss(suggestion, later), (link) => AccountLink.confirm(link, later)));
  });

  it("never confirms or dismisses a declared link", () => {
    assertNone(AccountLink.confirm(declared, later));
    assertNone(AccountLink.dismiss(declared, later));
  });

  it("drops a standing written on a declared link, which stays confirmed", () => {
    const decoded = readLink({
      party: 1,
      account: "party-acct:2",
      basis: { basis: "declared", at: 0, standing: { standing: "dismissed", at: 0 } },
    });
    assertSome(O.map(decoded, AccountLink.confirmed), true);
    assertSome(O.flatMap(decoded, S.encodeOption(AccountLink)), {
      party: 1,
      account: "party-acct:2",
      basis: { basis: "declared", at: 0 },
    });
  });

  it("refuses a suggestion that does not say what it was suggested from", () => {
    assertNone(
      readLink({
        party: 1,
        account: "party-acct:2",
        basis: { basis: "suggested", at: 0, standing: { standing: "proposed" } },
      })
    );
  });

  it("refuses a confirmed suggestion without the instant it was confirmed", () => {
    assertNone(
      readLink({
        party: 1,
        account: "party-acct:2",
        basis: {
          basis: "suggested",
          at: 0,
          from: { account: "party-acct:1", url: "https://x.com/example" },
          standing: { standing: "confirmed" },
        },
      })
    );
  });
});
