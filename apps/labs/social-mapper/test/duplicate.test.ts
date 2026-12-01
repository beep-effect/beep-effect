import * as Sha256 from "@beep/schema/Sha256";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Dimensions, ImageAsset } from "@/core/asset";
import { Judgement, Producer } from "@/core/depiction";
import { AssetUse, DuplicateGroup, HeldCopy } from "@/core/duplicate";
import type { Verdict } from "@/core/depiction";

const file = (digit: string) => Sha256.Sha256Hex.make(Str.repeat(64)(digit));

const use = (post: string, published: O.Option<number>) =>
  O.getOrThrow(
    S.decodeOption(AssetUse)({
      post,
      source: "https://www.instagram.com/p/CxYz_12-aa",
      author: { id: "party-acct:instagram:1", platform: "instagram", identity: { by: "handle", handle: "poster" } },
      slot: 0,
      ...O.match(published, { onNone: () => ({}), onSome: (publishedAt) => ({ publishedAt }) }),
    })
  );

const copy = (digit: string, verdict: O.Option<Verdict> = O.none(), uses: ReadonlyArray<AssetUse> = []) =>
  HeldCopy.make({
    asset: ImageAsset.make({
      id: file(digit),
      bytes: ByteSize.bytes(100),
      mediaType: "image/jpeg",
      dimensions: Dimensions.make({ width: 10, height: 10 }),
      savedAt: DateTime.makeUnsafe(0),
    }),
    uses,
    judgement: O.map(verdict, (held) =>
      Judgement.make({ verdict: held, producer: Producer.cases.human.make({ at: DateTime.makeUnsafe(0) }) })
    ),
  });

describe("AssetUse", () => {
  it("orders the newest post first and the undated last", () => {
    const sorted = A.sort(
      [use("post:a", O.some(1)), use("post:b", O.none()), use("post:c", O.some(9))],
      AssetUse.order
    );
    deepStrictEqual(
      A.map(sorted, ({ post }) => post),
      ["post:c", "post:a", "post:b"]
    );
  });
});

describe("HeldCopy", () => {
  it("counts each post once however many of its slots hold the file", () => {
    strictEqual(
      HeldCopy.posts(copy("a", O.none(), [use("post:a", O.none()), use("post:a", O.none()), use("post:b", O.none())])),
      2
    );
  });
});

describe("DuplicateGroup", () => {
  it("lists the lead before the other copies", () => {
    deepStrictEqual(
      A.map(DuplicateGroup.copies({ lead: copy("a"), members: [copy("b"), copy("c")] }), ({ asset }) => asset.id),
      [file("a"), file("b"), file("c")]
    );
  });

  it("offers the one verdict the judged copies agree on to the unjudged ones", () => {
    const group = DuplicateGroup.make({
      lead: copy("a", O.some("depicted")),
      members: [copy("b"), copy("c", O.some("depicted")), copy("d")],
    });
    assertSome(
      O.map(DuplicateGroup.agreed(group), ({ verdict, assets }) => [verdict, assets]),
      ["depicted", [file("b"), file("d")]]
    );
  });

  it("offers nothing when no copy is judged, the verdicts differ or every copy is judged", () => {
    assertNone(DuplicateGroup.agreed({ lead: copy("a"), members: [copy("b")] }));
    assertNone(
      DuplicateGroup.agreed({ lead: copy("a", O.some("depicted")), members: [copy("b", O.some("absent")), copy("c")] })
    );
    assertNone(DuplicateGroup.agreed({ lead: copy("a", O.some("absent")), members: [copy("b", O.some("absent"))] }));
  });
});
