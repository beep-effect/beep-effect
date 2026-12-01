import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as R from "effect/Record";
import { Account } from "@/core/account";
import { AccountSurfaces, PartyGet, PartyList, SurfacePosts } from "@/core/rpcs/index";
import * as Operation from "@/core/rpcs/Operation";
import * as Served from "@/core/rpcs/server";

describe("operation modules", () => {
  it("lists each contract under the name its module is filed under", () => {
    const tags = A.map(Operation.contracts({ PartyList, PartyGet, AccountSurfaces, SurfacePosts }), ({ _tag }) => _tag);
    expect(tags).toEqual(["PartyList", "PartyGet", "AccountSurfaces", "SurfacePosts"]);
  });

  it("keys each handler by its operation", () => {
    expect(R.keys(Operation.handlers(Served))).toEqual([
      "AccountResolve",
      "AccountSurfaces",
      "DepictionClear",
      "DepictionJudge",
      "LinkConfirm",
      "LinkDeclare",
      "LinkDismiss",
      "LinkDisplaced",
      "LinkRemove",
      "NearGroups",
      "PartyAccounts",
      "PartyCreate",
      "PartyGet",
      "PartyLinks",
      "PartyList",
      "PartyRelabel",
      "PlatformList",
      "ReferenceAdd",
      "ReferenceCanonical",
      "ReferenceRemove",
      "ReviewCounts",
      "ReviewQueue",
      "SessionList",
      "SessionOpen",
      "SurfaceDownload",
      "SurfaceMapRun",
      "SurfaceMapStop",
      "SurfaceMapWatch",
      "SurfacePosts",
    ]);
  });

  it("refuses a module filed under a name that is not its contract's tag", () => {
    // @ts-expect-error the key `Feed` is not the tag `SurfacePosts`
    expect(Operation.contracts({ Feed: SurfacePosts })).toHaveLength(1);
  });

  it("refuses a slot that is not the schema its contract was made from", () => {
    // @ts-expect-error `Success` is `Account` while the contract streams `StoredPost`
    expect(Operation.contracts({ SurfacePosts: { ...SurfacePosts, Success: Account } })).toHaveLength(1);
  });

  it("refuses to serve a module that has no handler", () => {
    // @ts-expect-error the contract-only module has no `Handler`
    expect(R.keys(Operation.handlers({ SurfacePosts }))).toEqual(["SurfacePosts"]);
  });
});
