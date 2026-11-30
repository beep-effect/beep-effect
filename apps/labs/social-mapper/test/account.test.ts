import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Account, AccountIdentity, AccountQuery } from "@/core/account";

const readAccount = S.decodeUnknownOption(Account);

const handle = Identifier.NormalizedHandle.make;

describe("AccountIdentity", () => {
  it("keys an account by the site's native id and leaves its handle optional", () => {
    const account = readAccount({
      id: "party-acct:1",
      platform: "instagram",
      identity: { by: "native", native: "25025320" },
    });
    assertSome(O.flatMap(account, Account.native), Identifier.IdentifierValue.make("25025320"));
    assertSome(
      O.map(account, (held) => O.isNone(Account.handle(held))),
      true
    );
  });

  it("keys an account by handle on a site that exposes no id", () => {
    const account = readAccount({
      id: "party-acct:2",
      platform: "vsco",
      identity: { by: "handle", handle: "example" },
    });
    assertSome(O.flatMap(account, Account.handle), handle("example"));
    assertSome(
      O.map(account, (held) => O.isNone(Account.native(held))),
      true
    );
  });

  it("refuses a handle that is not in normalised lower case", () => {
    assertNone(readAccount({ id: "party-acct:3", platform: "x", identity: { by: "handle", handle: "Example" } }));
  });

  it("refuses an account whose id lacks the account scheme", () => {
    assertNone(readAccount({ id: "3", platform: "x", identity: { by: "handle", handle: "example" } }));
  });

  it("drops a native id written on a handle-keyed identity", () => {
    const account = readAccount({
      id: "party-acct:4",
      platform: "vsco",
      identity: { by: "handle", handle: "example", native: "99" },
    });
    assertSome(
      O.map(account, (held) => O.isNone(Account.native(held))),
      true
    );
  });
});

describe("Account.rename", () => {
  it("replaces the handle of a natively keyed account and keeps its id", () => {
    const account = Account.make({
      id: Ids.AccountId.make("party-acct:5"),
      platform: "instagram",
      identity: AccountIdentity.cases.native.make({
        native: Identifier.IdentifierValue.make("42"),
        handle: O.some(handle("before")),
      }),
    });
    const renamed = Account.rename(account, handle("after"));
    assertSome(Account.handle(renamed), handle("after"));
    assertSome(Account.native(renamed), Identifier.IdentifierValue.make("42"));
    deepStrictEqual(renamed.id, account.id);
  });

  it("re-keys a handle-keyed account under its new handle with the same lab id", () => {
    const account = Account.make({
      id: Ids.AccountId.make("party-acct:6"),
      platform: "vsco",
      identity: AccountIdentity.cases.handle.make({ handle: handle("before") }),
    });
    const renamed = Account.rename(account, handle("after"));
    assertSome(Account.handle(renamed), handle("after"));
    deepStrictEqual(renamed.id, account.id);
  });
});

describe("AccountQuery", () => {
  it("asks for an account by the URL of one of its listings", () => {
    const query = S.decodeOption(AccountQuery)({
      by: "url",
      locator: { platform: "instagram", target: "/example/tagged" },
    });
    assertSome(O.map(query, AccountQuery.guards.url), true);
  });
});
