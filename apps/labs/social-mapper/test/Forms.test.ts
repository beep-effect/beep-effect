import * as Identifier from "@beep/party-domain/Identifier";
import { describe, it } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import { AccountEntry, draftOf, queryOf } from "@/client/Forms";
import { AccountQuery } from "@/core/account";
import { PartyDraft } from "@/core/party";

describe("the party form", () => {
  it.effect("drafts each kind of party under its trimmed name", () =>
    Effect.gen(function* () {
      const person = yield* draftOf("Person", "  Dana ");
      deepStrictEqual(person, PartyDraft.cases.Person.make({ label: "Dana" }));
      const organisation = yield* draftOf("Organization", "Acme");
      strictEqual(organisation._tag, "Organization");
      strictEqual(PartyDraft.guards.Organization(organisation) && O.isNone(organisation.orgKind), true);
      const collective = yield* draftOf("Acme")("CollectiveAgent");
      strictEqual(PartyDraft.guards.CollectiveAgent(collective) && collective.collectiveKind, "other");
    })
  );

  it.effect("refuses a party with no name", () =>
    Effect.gen(function* () {
      const refused = yield* Effect.flip(draftOf("Person", "   "));
      strictEqual(refused._tag, "LabelMissing");
    })
  );
});

describe("the account form", () => {
  it.effect("asks for an account by the address of one of its listings", () =>
    Effect.gen(function* () {
      const query = yield* queryOf(
        AccountEntry.make({ by: "url", text: " https://www.instagram.com/dana ", platform: "x" })
      );
      strictEqual(AccountQuery.guards.url(query) && query.locator.platform, "instagram");
    })
  );

  it.effect("asks for an account by a handle on the chosen site, without its at sign", () =>
    Effect.gen(function* () {
      const query = yield* queryOf(AccountEntry.make({ by: "handle", text: "@Dana", platform: "tiktok" }));
      deepStrictEqual(
        query,
        AccountQuery.cases.handle.make({ platform: "tiktok", handle: Identifier.NormalizedHandle.make("dana") })
      );
    })
  );

  it.effect("refuses text that is no listing address or no handle", () =>
    Effect.gen(function* () {
      const address = yield* Effect.flip(
        queryOf(AccountEntry.make({ by: "url", text: "not an address", platform: "instagram" }))
      );
      deepStrictEqual([address._tag, address.text], ["EntryUnreadable", "not an address"]);
      const handle = yield* Effect.flip(queryOf(AccountEntry.make({ by: "handle", text: "@", platform: "x" })));
      strictEqual(handle._tag, "EntryUnreadable");
    })
  );
});
