import { IdentityAuthority } from "@beep/identity/Authority";
import { $I } from "@beep/identity/packages";
import { FileRoute, HostedUrl, hostedUrl, PathRoute, PublicOrigin, SitePath, SiteRoute } from "@beep/public-site";
import { describe, expect, expectTypeOf, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Order from "effect/Order";
import * as S from "effect/Schema";

const D3_ROUTES = [
  "ns",
  "taxonomy",
  "docs",
  "api",
  "llms.txt",
  "mcp",
  "goals",
  "explorations",
  "research",
  ".well-known",
  "sitemap.xml",
] as const;

describe("PublicOrigin", () => {
  it("is the apex literal", () => {
    expect(PublicOrigin.literal).toBe("https://beep-effect.com");
    expectTypeOf<PublicOrigin>().toEqualTypeOf<"https://beep-effect.com">();
    expect(S.is(PublicOrigin)("https://beep-effect.com")).toBe(true);
    expect(S.is(PublicOrigin)("https://www.beep-effect.com")).toBe(false);
  });
});

describe("SiteRoute", () => {
  it("reserves exactly the D3 route table", () => {
    expect(SiteRoute.literals).toEqual(D3_ROUTES);
    expectTypeOf<SiteRoute>().toEqualTypeOf<(typeof D3_ROUTES)[number]>();
  });

  it("partitions into file routes and nested-path routes", () => {
    const partition = [...FileRoute.literals, ...PathRoute.literals];
    expect(A.sort(partition, Order.String)).toEqual(A.sort(D3_ROUTES, Order.String));
    expectTypeOf<FileRoute | PathRoute>().toEqualTypeOf<SiteRoute>();
  });
});

describe("hostedUrl", () => {
  it("builds every reserved route without a path", () => {
    for (const route of D3_ROUTES) {
      expect(hostedUrl(route)).toBe(`https://beep-effect.com/${route}`);
      expect(S.is(HostedUrl)(hostedUrl(route))).toBe(true);
    }
  });

  it("returns exact template-literal types", () => {
    expectTypeOf(hostedUrl("docs")).toEqualTypeOf<"https://beep-effect.com/docs">();
    expectTypeOf(hostedUrl("llms.txt")).toEqualTypeOf<"https://beep-effect.com/llms.txt">();
    expectTypeOf(hostedUrl("docs", "identity/Id")).toEqualTypeOf<"https://beep-effect.com/docs/identity/Id">();
    const dynamicPath: string = "x";
    expectTypeOf(hostedUrl("api", dynamicPath)).toEqualTypeOf<`https://beep-effect.com/api/${string}`>();
  });

  it("joins a nested path below a path route", () => {
    expect(hostedUrl("docs", "identity/Id")).toBe("https://beep-effect.com/docs/identity/Id");
    expect(hostedUrl(".well-known", "security.txt")).toBe("https://beep-effect.com/.well-known/security.txt");
    expect(S.is(HostedUrl)(hostedUrl("api", "repo-cli"))).toBe(true);
  });

  it("rejects a path on file routes and an unknown route at the type level", () => {
    // @ts-expect-error -- file routes take no path. Owner: @beep/public-site. Exit: remove if the API is meant to accept this.
    hostedUrl("llms.txt", "extra");
    // @ts-expect-error -- file routes take no path. Owner: @beep/public-site. Exit: remove if the API is meant to accept this.
    hostedUrl("sitemap.xml", "extra");
    // @ts-expect-error -- unknown route. Owner: @beep/public-site. Exit: remove if the API is meant to accept this.
    hostedUrl("blog");
  });

  it("rejects a path when a union route may be a file route", () => {
    const anyRoute = (route: SiteRoute) =>
      // @ts-expect-error -- the union includes file routes. Owner: @beep/public-site. Exit: remove if the API is meant to accept this.
      hostedUrl(route, "x");
    const fileOrDocs = (route: "llms.txt" | "docs") =>
      // @ts-expect-error -- the union includes a file route. Owner: @beep/public-site. Exit: remove if the API is meant to accept this.
      hostedUrl(route, "extra");
    const bare = (route: SiteRoute) => hostedUrl(route);
    expect([anyRoute, fileOrDocs].length).toBe(2);
    expect(bare("llms.txt")).toBe("https://beep-effect.com/llms.txt");
  });

  it("rejects empty and absolute literal paths at the type level", () => {
    // @ts-expect-error -- a nested path is relative. Owner: @beep/public-site. Exit: remove if the API is meant to accept this.
    hostedUrl("docs", "/leading");
    // @ts-expect-error -- a nested path is non-empty. Owner: @beep/public-site. Exit: remove if the API is meant to accept this.
    hostedUrl("docs", "");
  });

  it("treats an explicit undefined path as no path", () => {
    const maybePath: string | undefined = undefined as string | undefined;
    expect(hostedUrl("docs", undefined)).toBe("https://beep-effect.com/docs");
    expect(hostedUrl("docs", maybePath)).toBe("https://beep-effect.com/docs");
  });

  it("validates relative paths with SitePath", () => {
    expect(S.is(SitePath)("a/b.html")).toBe(true);
    expect(S.is(SitePath)("/a")).toBe(false);
    expect(S.is(SitePath)(".well-known-ish/x")).toBe(true);
    for (const unsafe of [
      "..",
      "../x",
      ".",
      "./x",
      "a/../b",
      "a/./b",
      "a/..",
      "a?b",
      "a#b",
      "a//b",
      "a/",
      "%2e%2e/x",
      "a/.%2E/b",
      "%2E",
      "a\\..\\b",
      "..\\x",
    ]) {
      expect(S.is(SitePath)(unsafe)).toBe(false);
    }
  });

  it.prop(
    "hosts every schema-derived route at a URL the HostedUrl schema accepts",
    [Arbitrary.schema(SiteRoute)],
    ([route]) => {
      const url = hostedUrl(route);
      expect(url).toBe(`https://beep-effect.com/${route}`);
      expect(S.is(HostedUrl)(url)).toBe(true);
    }
  );
});

describe("identity drift", () => {
  it("keeps hostedUrl('ns') + '/' equal to the identity authority", () => {
    const authority = `${hostedUrl("ns")}/` as const;
    expect(authority).toBe($I.iri);
    expect(authority).toBe(IdentityAuthority);
    expectTypeOf(authority).toEqualTypeOf<typeof IdentityAuthority>();
    expectTypeOf(authority).toEqualTypeOf<typeof $I.iri>();
    expectTypeOf(authority).toEqualTypeOf<"https://beep-effect.com/ns/">();
  });
});
