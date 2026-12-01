import * as Ids from "@beep/party-domain/Ids";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  appliedNote,
  groupNote,
  hintName,
  keptInPlace,
  lingering,
  postedWhere,
  ReviewPane,
  standing,
  stateName,
} from "@/client/Review";
import { ReviewHint, ReviewItem, ReviewSource, ReviewState } from "@/core/depiction";
import { SurfaceKey } from "@/core/surface";
import { grid } from "./store.layer.ts";

const lead = O.getOrThrow(
  S.decodeOption(ReviewSource)({
    post: "post:1",
    source: "https://www.instagram.com/p/CxYz_12-aa",
    author: { id: "party-acct:instagram:1", platform: "instagram", identity: { by: "handle", handle: "poster" } },
    slot: 0,
    hint: "taggedHere",
  })
);

const file = (digit: string) => Sha256.Sha256Hex.make(Str.repeat(64)(digit));

const item = (digit: string) =>
  ReviewItem.make({ party: PartyId.make(1), kind: "image", asset: file(digit), sources: [lead], judgement: O.none() });

describe("keptInPlace", () => {
  it("keeps the shown order, takes fresh copies and adds new pictures after", () => {
    const shown = [item("a"), item("b")];
    const fresh = [item("c"), item("b"), item("a")];
    deepStrictEqual(
      A.map(keptInPlace(shown, fresh, HashMap.empty()), ({ asset }) => asset),
      [file("a"), file("b"), file("c")]
    );
  });

  it("keeps a picture judged out of the state and drops one that left otherwise", () => {
    const shown = [item("a"), item("b"), item("c")];
    const fresh = [item("b")];
    const ruled = HashMap.make([file("a"), ReviewState.Enum.absent]);
    deepStrictEqual(
      A.map(keptInPlace(fresh, ruled)(shown), ({ asset }) => asset),
      [file("a"), file("b")]
    );
  });
});

describe("standing", () => {
  it("reads the operator's call before the stored judgement", () => {
    strictEqual(standing(item("a"), HashMap.make([file("a"), ReviewState.Enum.depicted])), "depicted");
    strictEqual(standing(HashMap.empty<Sha256.Sha256Hex, ReviewState>())(item("a")), "unjudged");
  });
});

describe("lingering", () => {
  it("counts the pictures judged out of the shown state", () => {
    const pane = ReviewPane.make({ state: "unjudged", items: [item("a"), item("b"), item("c")], more: false });
    const ruled = HashMap.make([file("a"), ReviewState.Enum.absent], [file("c"), ReviewState.Enum.unjudged]);
    strictEqual(lingering(pane, ruled), 1);
    strictEqual(lingering(HashMap.empty<Sha256.Sha256Hex, ReviewState>())(pane), 0);
  });
});

describe("appliedNote", () => {
  it("counts one copy and several", () => {
    strictEqual(appliedNote(1), "Applied to 1 copy");
    strictEqual(appliedNote(3), "Applied to 3 copies");
  });
});

describe("names", () => {
  it("names every state and every reason", () => {
    deepStrictEqual(A.map(ReviewState.literals, stateName), ["Unjudged", "Depicted", "Absent"]);
    deepStrictEqual(A.map(ReviewHint.literals, hintName), [
      "Tagged here",
      "Tagged in post",
      "Co-author",
      "On tagged tab",
      "Own post",
      "On own listing",
    ]);
  });
});

describe("postedWhere", () => {
  it("gives the day and the listing it was found on", () => {
    strictEqual(
      postedWhere({
        publishedAt: O.some(DateTime.makeUnsafe(0)),
        foundOn: SurfaceKey.makeOption({
          account: Ids.AccountId.make("party-acct:instagram:1"),
          listing: grid("tagged"),
        }),
      }),
      "1970-01-01 · found on tagged"
    );
  });

  it("says undated when the post carries no date", () => {
    strictEqual(postedWhere({ publishedAt: O.none(), foundOn: O.none() }), "Undated");
  });
});

describe("groupNote", () => {
  it("counts one copy or several", () => {
    strictEqual(groupNote({ verdict: "depicted", assets: [file("a")] }), "Marks 1 unjudged copy depicted.");
    strictEqual(groupNote({ verdict: "absent", assets: [file("a"), file("b")] }), "Marks 2 unjudged copies absent.");
  });
});
