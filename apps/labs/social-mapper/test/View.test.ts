import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import * as Party from "@beep/party-domain/Party";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { RpcClientDefect, RpcClientError } from "effect/rpc/RpcClientError";
import * as S from "effect/Schema";
import { LabelMissing } from "@/client/Forms";
import { PictureUnreadable } from "@/client/Upload";
import {
  accountName,
  assetPath,
  basisName,
  confirmedAccounts,
  kindName,
  listingName,
  offeredListings,
  partyKind,
  reason,
  shownLinks,
  status,
  surfacesOf,
  tilesOf,
  trouble,
} from "@/client/View";
import { Account, AccountIdentity } from "@/core/account";
import { AccountClaimed, AccountLink, LinkBasis, LinkedAccount, OutboundLink, SuggestionStanding } from "@/core/link";
import { AuthRequired, MapperFailed, RateLimited, Unavailable } from "@/core/locator";
import { CanonicalRemoval } from "@/core/party";
import { StoredPost } from "@/core/post";
import { Standing } from "@/core/standing";
import { InstagramListing, Surface, SurfaceKey, SurfaceListing } from "@/core/surface";
import { grid } from "./store.layer.ts";

const sha = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");

const dana = Ids.AccountId.make("party-acct:instagram:1");

const friend = Ids.AccountId.make("party-acct:instagram:2");

const byHandle = (id: Ids.AccountId, handle: string) =>
  Account.make({
    id,
    platform: "instagram",
    identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make(handle) }),
  });

const at = DateTime.makeUnsafe(0);

const declared = LinkBasis.cases.declared.make({ at });

const suggested = (standing: SuggestionStanding) =>
  LinkBasis.cases.suggested.make({
    from: OutboundLink.make({ account: friend, url: new URL("https://example.com") }),
    at,
    standing,
  });

const linked = (id: Ids.AccountId, basis: LinkBasis) =>
  LinkedAccount.make({
    link: AccountLink.make({ party: PartyId.make(1), account: id, basis }),
    account: byHandle(id, "someone"),
  });

const decodePost = S.decodeUnknownEffect(StoredPost);

const failedWith = flow(AsyncResult.fail, trouble);

describe("a surface's standing in words", () => {
  it.effect("words each standing and each failure", () =>
    Effect.sync(() => {
      deepStrictEqual(
        A.map(
          [
            Standing.cases.unmapped.make({}),
            Standing.cases.mapping.make({ startedAt: at, resumed: false, placed: 3 }),
            Standing.cases.complete.make({ finishedAt: at, caughtUp: false }),
            Standing.cases.partial.make({ finishedAt: at, halt: "stopped" }),
          ],
          (standing) => {
            const { label, tone } = status(standing);
            return [label, tone];
          }
        ),
        [
          ["Not mapped", "outline"],
          ["Mapping, 3 new", "default"],
          ["Complete", "secondary"],
          ["Partial (stopped)", "outline"],
        ]
      );
      deepStrictEqual(
        [
          reason(AuthRequired.make({ platform: "x" })),
          reason(RateLimited.make({ platform: "x" })),
          reason(Unavailable.make({ platform: "x", reason: "private" })),
          reason(MapperFailed.make({ platform: "x", detail: "broken page" })),
        ],
        ["Sign in to x, then map again", "x asked for a pause", "The listing is private", "broken page"]
      );
      const failed = status(
        Standing.cases.failed.make({ finishedAt: at, failure: AuthRequired.make({ platform: "x" }) })
      );
      deepStrictEqual([failed.label, failed.tone], ["Sign in to x, then map again", "destructive"]);
    })
  );
});

describe("a failed call in plain words", () => {
  it.effect("says nothing for a call that did not fail or was only interrupted", () =>
    Effect.sync(() => {
      const quiet = [AsyncResult.initial(), AsyncResult.success(1), Cause.interrupt().pipe(AsyncResult.failure)];
      deepStrictEqual(A.map(quiet, flow(trouble, O.isNone)), [true, true, true]);
    })
  );

  it.effect("words the failures the window knows and falls back to the error's own message", () =>
    Effect.sync(() => {
      const holder = PartyId.make(2);
      assertSome(
        failedWith(AccountClaimed.make({ account: dana, holder })),
        "That account already belongs to another party. Remove it there first."
      );
      assertSome(
        failedWith(CanonicalRemoval.make({ party: PartyId.make(1), asset: sha })),
        "The canonical image cannot be removed. Make another image canonical first."
      );
      assertSome(failedWith(LabelMissing.make({})), "Type a name for the party.");
      assertSome(failedWith(PictureUnreadable.make({ file: "dana.png" })), "The file dana.png could not be read.");
      const offline = RpcClientError.make({ reason: RpcClientDefect.make({ message: "offline", cause: null }) });
      assertSome(failedWith(offline), "The library server did not answer.");
      const odd = Cause.die(new Error("something odd")).pipe(AsyncResult.failure);
      assertSome(trouble(odd), "something odd");
    })
  );
});

describe("names the window shows", () => {
  it.effect("names kinds of party, listings, accounts and assets", () =>
    Effect.sync(() => {
      deepStrictEqual(A.map(["Person", "Organization", "CollectiveAgent"] as const, kindName), [
        "Person",
        "Organisation",
        "Collective",
      ]);
      strictEqual(partyKind(Party.Person.make({ id: PartyId.make(1), keys: [], label: "Dana" })), "Person");
      strictEqual(assetPath(sha), `/assets/${sha}`);
      strictEqual(accountName(byHandle(dana, "dana")), "@dana");
      strictEqual(
        accountName(
          Account.make({
            id: dana,
            platform: "instagram",
            identity: AccountIdentity.cases.native.make({ native: Identifier.IdentifierValue.make("123") }),
          })
        ),
        "#123"
      );
      deepStrictEqual(A.map(offeredListings("x"), listingName), ["tweets", "media"]);
      deepStrictEqual(A.map(offeredListings("vsco"), listingName), ["gallery"]);
      deepStrictEqual(A.map(offeredListings("reddit"), listingName), ["submitted"]);
      strictEqual(basisName(declared), "Declared");
      deepStrictEqual(
        A.map(
          [
            SuggestionStanding.cases.proposed.make({}),
            SuggestionStanding.cases.confirmed.make({ at }),
            SuggestionStanding.cases.dismissed.make({ at }),
          ],
          (standing) => basisName(suggested(standing))
        ),
        ["Suggested", "Suggested, kept", "Suggested, turned down"]
      );
    })
  );
});

describe("the surfaces of an account", () => {
  it.effect("shows every offered listing, kept or not, then the other kept ones", () =>
    Effect.sync(() => {
      const account = byHandle(dana, "dana");
      const reels = SurfaceKey.make({ account: dana, listing: grid("reels") });
      const highlight = SurfaceKey.make({
        account: dana,
        listing: SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.highlight.make({ id: "17" }) }),
      });
      const shown = surfacesOf(account, [Surface.make({ key: reels, pages: 4 }), Surface.empty(highlight)]);
      deepStrictEqual(
        A.map(shown, ({ key, pages }) => [listingName(key.listing), pages]),
        [
          ["posts", 0],
          ["reels", 4],
          ["tagged", 0],
          ["stories", 0],
          ["highlight 17", 0],
        ]
      );
    })
  );
});

describe("a party's links", () => {
  it.effect("keeps declared and confirmed links and hides turned-down suggestions", () =>
    Effect.sync(() => {
      const links = [
        linked(dana, declared),
        linked(friend, suggested(SuggestionStanding.cases.proposed.make({}))),
        linked(
          Ids.AccountId.make("party-acct:instagram:3"),
          suggested(SuggestionStanding.cases.dismissed.make({ at }))
        ),
        linked(
          Ids.AccountId.make("party-acct:instagram:4"),
          suggested(SuggestionStanding.cases.confirmed.make({ at }))
        ),
      ];
      deepStrictEqual(
        A.map(confirmedAccounts(links), ({ id }) => id),
        [dana, Ids.AccountId.make("party-acct:instagram:4")]
      );
      deepStrictEqual(
        A.map(shownLinks(links), ({ account }) => account.id),
        [dana, friend, Ids.AccountId.make("party-acct:instagram:4")]
      );
    })
  );
});

describe("the tiles of a surface's posts", () => {
  it.effect("lays out every slot in order with its file, date, address and tag hint", () =>
    Effect.gen(function* () {
      const post = yield* decodePost({
        id: "post:1",
        source: "https://www.instagram.com/p/CxYz_12-ab",
        author: friend,
        publishedAt: 86_400_000,
        observedAt: 0,
        slots: [
          { ordinal: 0, kind: "image", asset: sha },
          { ordinal: 1, kind: "video", tags: [{ account: dana }] },
        ],
      });
      const tiles = tilesOf([dana])([post]);
      deepStrictEqual(
        A.map(tiles, ({ asset, kind, ordinal, taggedHere }) => [ordinal, kind, O.isSome(asset), taggedHere]),
        [
          [0, "image", true, false],
          [1, "video", false, true],
        ]
      );
      strictEqual(tiles[0]?.address, "https://www.instagram.com/p/CxYz_12-ab");
      assertSome(O.map(tiles[0]?.publishedAt ?? O.none(), DateTime.formatIsoDateUtc), "1970-01-02");
      deepStrictEqual(
        A.map(tilesOf([post], []), ({ taggedHere }) => taggedHere),
        [false, false]
      );
    })
  );
});
