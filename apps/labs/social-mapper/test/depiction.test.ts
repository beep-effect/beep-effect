import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Depiction, Judgement, Producer, ReviewItem, ReviewSource, ReviewTally, ReviewWindow } from "@/core/depiction";
import type { ReviewHint } from "@/core/depiction";

const asset = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const readDepiction = S.decodeUnknownOption(Depiction);

const depiction = (producer: unknown, verdict = "depicted") =>
  readDepiction({ party: 1, asset, judgement: { verdict, producer } });

describe("Producer", () => {
  it("records a human verdict with only its instant", () => {
    assertSome(
      O.map(depiction({ by: "human", at: 0 }), ({ judgement }) => Producer.guards.human(judgement.producer)),
      true
    );
  });

  it("records a model verdict with its name, version and confidence", () => {
    assertSome(
      O.map(depiction({ by: "model", model: "arcface", version: "r100", confidence: 0.92, at: 0 }), ({ judgement }) =>
        Producer.guards.model(judgement.producer)
      ),
      true
    );
  });

  it("refuses a model verdict without a confidence", () => {
    assertNone(depiction({ by: "model", model: "arcface", version: "r100", at: 0 }));
  });

  it("refuses a confidence outside zero to one", () => {
    assertNone(depiction({ by: "model", model: "arcface", version: "r100", confidence: 1.5, at: 0 }));
  });

  it("refuses a tag as a producer", () => {
    assertNone(depiction({ by: "tag", at: 0 }));
  });

  it("refuses unjudged as a stored verdict", () => {
    assertNone(depiction({ by: "human", at: 0 }, "unjudged"));
  });

  it("drops a confidence written on a human verdict", () => {
    assertSome(O.flatMap(depiction({ by: "human", at: 0, confidence: 0.5 }), S.encodeOption(Depiction)), {
      party: 1,
      asset,
      judgement: { verdict: "depicted", producer: { by: "human", at: 0 } },
    });
  });
});

const readSource = S.decodeUnknownOption(ReviewSource);

const source = (slot: number, hint: ReviewHint, published: O.Option<number>) =>
  O.getOrThrow(
    readSource({
      post: `post:${slot}`,
      source: "https://www.instagram.com/p/CxYz_12-aa",
      author: { id: "party-acct:instagram:1", platform: "instagram", identity: { by: "handle", handle: "poster" } },
      slot,
      hint,
      ...O.match(published, { onNone: () => ({}), onSome: (publishedAt) => ({ publishedAt }) }),
    })
  );

const item = (file: string, lead: ReviewSource, verdict: O.Option<"depicted" | "absent"> = O.none()) =>
  ReviewItem.make({
    party: PartyId.make(1),
    kind: "image",
    asset: Sha256.Sha256Hex.make(file),
    sources: [lead],
    judgement: O.map(verdict, (held) =>
      Judgement.make({ verdict: held, producer: Producer.cases.human.make({ at: DateTime.makeUnsafe(0) }) })
    ),
  });

describe("ReviewSource", () => {
  it("ranks the reasons from a tag on the picture down to a listing of the party", () => {
    const hints: ReadonlyArray<ReviewHint> = [
      "ownListing",
      "taggedTab",
      "ownPost",
      "coauthor",
      "taggedHere",
      "taggedInPost",
    ];
    deepStrictEqual(
      A.map(
        A.sort(
          A.map(hints, (hint, slot) => source(slot, hint, O.none())),
          ReviewSource.order
        ),
        ({ hint }) => hint
      ),
      ["taggedHere", "taggedInPost", "coauthor", "taggedTab", "ownPost", "ownListing"]
    );
  });
});

describe("ReviewItem", () => {
  it("starts unjudged as the absence of a judgement", () => {
    strictEqual(ReviewItem.state(item(asset, source(0, "ownPost", O.none()))), "unjudged");
  });

  it("reads a verdict as the state", () => {
    strictEqual(ReviewItem.state(item(asset, source(0, "ownPost", O.none()), O.some("absent"))), "absent");
  });

  it("orders by the strongest reason, then the newest, then the undated, then the file", () => {
    const later = Str.repeat(64)("f");
    const queue = A.sort(
      [
        item(asset, source(0, "taggedTab", O.some(5))),
        item(asset, source(1, "taggedHere", O.none())),
        item(later, source(2, "taggedTab", O.none())),
        item(asset, source(3, "taggedHere", O.some(1))),
        item(asset, source(4, "taggedTab", O.some(9))),
        item(asset, source(5, "taggedTab", O.none())),
      ],
      ReviewItem.order
    );
    deepStrictEqual(
      A.map(queue, (held) => ReviewItem.lead(held).slot),
      [3, 1, 4, 0, 5, 2]
    );
  });
});

describe("every value the depiction schemas admit", () => {
  const sameDepiction = S.toEquivalence(Depiction);

  it.prop(
    "stores a depiction in a form that reads back as the same depiction",
    [Arbitrary.schema(Depiction)],
    ([held]) => {
      const reread = O.flatMap(S.encodeOption(Depiction)(held), S.decodeOption(Depiction));
      assertSome(
        O.map(reread, (again) => sameDepiction(again, held)),
        true
      );
    }
  );
});

describe("ReviewTally", () => {
  it("counts every state", () => {
    const tally = ReviewTally.of([
      item(asset, source(0, "ownPost", O.none())),
      item(asset, source(1, "ownPost", O.none()), O.some("depicted")),
      item(asset, source(2, "ownPost", O.none()), O.some("depicted")),
      item(asset, source(3, "ownPost", O.none()), O.some("absent")),
    ]);
    deepStrictEqual([tally.unjudged, tally.depicted, tally.absent], [1, 2, 1]);
  });
});

describe("ReviewWindow", () => {
  const readWindow = S.decodeUnknownOption(ReviewWindow);

  it("accepts a page of one to two hundred items", () => {
    assertSome(
      O.map(readWindow({ state: "depicted", offset: 0, limit: 200 }), ({ limit }) => limit),
      200
    );
  });

  it("refuses an empty, an oversized or a negative page", () => {
    deepStrictEqual(
      A.map(
        [
          { state: "unjudged", offset: 0, limit: 0 },
          { state: "unjudged", offset: 0, limit: 201 },
          { state: "unjudged", offset: -1, limit: 10 },
          { state: "all", offset: 0, limit: 10 },
        ],
        (input) => O.isNone(readWindow(input))
      ),
      [true, true, true, true]
    );
  });
});
