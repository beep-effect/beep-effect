import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Account, AccountIdentity } from "@/core/account";
import { LocatorFromUrl } from "@/core/locator";
import { InstagramListing, Surface, SurfaceKey, SurfaceListing } from "@/core/surface";

const printed = S.encodeOption(LocatorFromUrl);

const byHandle = (platform: Account["platform"], handle: string) =>
  Account.make({
    id: Ids.AccountId.make(`party-acct:${platform}`),
    platform,
    identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make(handle) }),
  });

const addressOf = (account: Account, listing: SurfaceListing) =>
  O.flatMap(Surface.address(Surface.empty(SurfaceKey.make({ account: account.id, listing })), account), printed);

describe("Surface.address", () => {
  it("derives the tagged tab from the account's current handle", () => {
    const account = byHandle("instagram", "before");
    const listing = SurfaceListing.cases.instagram.make({
      listing: InstagramListing.cases.grid.make({ tab: "tagged" }),
    });
    assertSome(addressOf(account, listing), "https://www.instagram.com/before/tagged");
    assertSome(
      addressOf(Account.rename(account, Identifier.NormalizedHandle.make("after")), listing),
      "https://www.instagram.com/after/tagged"
    );
  });

  it("addresses a YouTube channel by its native id when the site gave one", () => {
    const account = Account.make({
      id: Ids.AccountId.make("party-acct:youtube"),
      platform: "youtube",
      identity: AccountIdentity.cases.native.make({
        native: Identifier.IdentifierValue.make("UCuAXFkgsw1L7xaCfnd5JJOw"),
        handle: Identifier.NormalizedHandle.makeOption("example"),
      }),
    });
    assertSome(
      addressOf(account, SurfaceListing.cases.youtube.make({ tab: "videos" })),
      "https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw/videos"
    );
  });

  it("addresses Facebook posts by the page id and every other tab by the page name", () => {
    const account = Account.make({
      id: Ids.AccountId.make("party-acct:facebook"),
      platform: "facebook",
      identity: AccountIdentity.cases.native.make({
        native: Identifier.IdentifierValue.make("100"),
        handle: Identifier.NormalizedHandle.makeOption("example.page"),
      }),
    });
    assertSome(
      addressOf(account, SurfaceListing.cases.facebook.make({ tab: "posts" })),
      "https://www.facebook.com/profile.php?id=100"
    );
    assertSome(
      addressOf(account, SurfaceListing.cases.facebook.make({ tab: "photos" })),
      "https://www.facebook.com/example.page/photos"
    );
    const unnamed = Account.make({
      id: Ids.AccountId.make("party-acct:facebook"),
      platform: "facebook",
      identity: AccountIdentity.cases.native.make({ native: Identifier.IdentifierValue.make("100") }),
    });
    assertNone(addressOf(unnamed, SurfaceListing.cases.facebook.make({ tab: "reels" })));
  });

  it("addresses a highlight reel without a handle", () => {
    const account = Account.make({
      id: Ids.AccountId.make("party-acct:instagram"),
      platform: "instagram",
      identity: AccountIdentity.cases.native.make({ native: Identifier.IdentifierValue.make("25025320") }),
    });
    const listing = SurfaceListing.cases.instagram.make({
      listing: InstagramListing.cases.highlight.make({ id: "17912345678901234" }),
    });
    assertSome(addressOf(account, listing), "https://www.instagram.com/stories/highlights/17912345678901234");
  });

  it("has no address for a grid tab of an account whose handle is unknown", () => {
    const account = Account.make({
      id: Ids.AccountId.make("party-acct:instagram"),
      platform: "instagram",
      identity: AccountIdentity.cases.native.make({ native: Identifier.IdentifierValue.make("25025320") }),
    });
    assertNone(
      addressOf(
        account,
        SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.grid.make({ tab: "posts" }) })
      )
    );
  });

  it("has no address when the account is not the surface's", () => {
    const owner = byHandle("x", "owner");
    const stranger = byHandle("instagram", "stranger");
    const surface = Surface.empty(
      SurfaceKey.make({ account: owner.id, listing: SurfaceListing.cases.x.make({ tab: "media" }) })
    );
    assertNone(Surface.address(surface, stranger));
  });

  it("addresses a site with a single listing from the handle alone", () => {
    assertSome(
      addressOf(byHandle("vsco", "example"), SurfaceListing.cases.vsco.make({})),
      "https://vsco.co/example/gallery"
    );
  });
});

describe("SurfaceListing", () => {
  it("refuses a tab the site does not have", () => {
    assertNone(S.decodeUnknownOption(SurfaceListing)({ platform: "x", tab: "reels" }));
  });

  it("names only the Instagram tagged grid as a tagged surface", () => {
    assertTrue(
      SurfaceListing.tagged(
        SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.grid.make({ tab: "tagged" }) })
      )
    );
    assertSome(
      O.map(
        S.decodeOption(SurfaceListing)({ platform: "instagram", listing: { kind: "grid", tab: "reels" } }),
        SurfaceListing.tagged
      ),
      false
    );
  });

  it("starts a surface unmapped with no cursor and no pages", () => {
    const surface = Surface.empty(
      SurfaceKey.make({ account: Ids.AccountId.make("party-acct:1"), listing: SurfaceListing.cases.tiktok.make({}) })
    );
    assertSome(S.encodeOption(Surface)(surface).pipe(O.map(({ standing }) => standing)), { state: "unmapped" });
  });
});

describe("every surface the schema admits", () => {
  const sameSurface = S.toEquivalence(Surface);

  it.prop(
    "stores a surface in a form that reads back as the same surface",
    [Arbitrary.schema(Surface)],
    ([surface]) => {
      const reread = O.flatMap(S.encodeOption(Surface)(surface), S.decodeOption(Surface));
      assertTrue(O.isSome(reread) && sameSurface(reread.value, surface));
    }
  );

  it.prop(
    "counts only the Instagram tagged tab as a tagged listing",
    [Arbitrary.schema(SurfaceListing)],
    ([listing]) => {
      strictEqual(
        SurfaceListing.tagged(listing),
        listing.platform === "instagram" && listing.listing.kind === "grid" && listing.listing.tab === "tagged"
      );
    }
  );
});
