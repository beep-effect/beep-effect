import * as Ids from "@beep/party-domain/Ids";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Depiction, Producer, ReviewItem } from "@/core/depiction";
import { PostId } from "@/core/post";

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

const item = (slot: number, taggedHere: boolean, published: O.Option<number>) =>
  ReviewItem.make({
    party: PartyId.make(1),
    post: PostId.make(`post:${slot}`),
    author: Ids.AccountId.make("party-acct:author"),
    linked: Ids.AccountId.make("party-acct:linked"),
    slot,
    kind: "image",
    asset: Sha256.Sha256Hex.make(asset),
    taggedHere,
    publishedAt: O.map(published, DateTime.makeUnsafe),
  });

describe("ReviewItem", () => {
  it("starts unjudged as the absence of a judgement", () => {
    assertNone(item(0, false, O.none()).judgement);
  });

  it("orders slots tagged here first, then the newest, then the undated", () => {
    const queue = A.sort(
      [
        item(0, false, O.some(5)),
        item(1, true, O.none()),
        item(2, false, O.none()),
        item(3, true, O.some(1)),
        item(4, false, O.some(9)),
      ],
      ReviewItem.order
    );
    deepStrictEqual(
      A.map(queue, ({ slot }) => slot),
      [3, 1, 4, 0, 2]
    );
  });
});
