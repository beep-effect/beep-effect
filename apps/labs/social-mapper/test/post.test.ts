import * as Ids from "@beep/party-domain/Ids";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { MediaSlot, StoredPost } from "@/core/post";

const readPost = S.decodeUnknownOption(StoredPost);

const post = (slots: ReadonlyArray<unknown>, extra: Record<string, unknown> = {}) =>
  readPost({
    id: "post:1",
    source: "https://www.instagram.com/p/CxYz_12-ab",
    author: "party-acct:author",
    observedAt: 1000,
    slots,
    ...extra,
  });

describe("StoredPost slots", () => {
  it("accepts slots numbered from zero in gallery order", () => {
    assertSome(
      O.map(
        post([
          { ordinal: 0, kind: "image" },
          { ordinal: 1, kind: "video" },
        ]),
        ({ slots }) => A.length(slots)
      ),
      2
    );
  });

  it("accepts a post with no slots", () => {
    assertSome(
      O.map(post([]), ({ slots }) => A.length(slots)),
      0
    );
  });

  it("refuses slots that skip an ordinal", () => {
    assertNone(
      post([
        { ordinal: 0, kind: "image" },
        { ordinal: 2, kind: "image" },
      ])
    );
  });

  it("refuses slots listed out of gallery order", () => {
    assertNone(
      post([
        { ordinal: 1, kind: "image" },
        { ordinal: 0, kind: "image" },
      ])
    );
  });

  it("refuses a gallery that does not start at zero", () => {
    assertNone(post([{ ordinal: 1, kind: "image" }]));
  });

  it("finds a slot by its ordinal", () => {
    const stored = post([
      { ordinal: 0, kind: "image" },
      { ordinal: 1, kind: "video", media: "17890" },
    ]);
    assertSome(
      O.flatMap(stored, (held) => O.map(StoredPost.slot(held, 1), ({ kind }) => kind)),
      "video"
    );
  });

  it("starts a slot with no tags and no asset until the file is saved", () => {
    const slot = MediaSlot.make({ ordinal: 0, kind: "image" });
    deepStrictEqual(slot.tags, []);
    assertNone(slot.asset);
  });
});

describe("StoredPost.edges", () => {
  it("derives tagged, mentioned and collaborated edges from the author, each target once", () => {
    const stored = post(
      [
        { ordinal: 0, kind: "image", tags: [{ account: "party-acct:friend" }] },
        { ordinal: 1, kind: "image", tags: [{ account: "party-acct:friend" }, { account: "party-acct:author" }] },
      ],
      { mentions: ["party-acct:mentioned", "party-acct:mentioned"], collaborators: ["party-acct:partner"] }
    );
    assertSome(
      O.map(stored, (held) => A.map(StoredPost.edges(held), ({ to, relation }) => [relation, to] as const)),
      [
        ["tagged", Ids.AccountId.make("party-acct:friend")],
        ["mentioned", Ids.AccountId.make("party-acct:mentioned")],
        ["collaborated", Ids.AccountId.make("party-acct:partner")],
      ]
    );
  });

  it("stamps every derived edge with the instant the post was read", () => {
    const stored = post([{ ordinal: 0, kind: "image", tags: [{ account: "party-acct:friend" }] }]);
    assertSome(
      O.flatMap(stored, (held) =>
        O.map(A.head(StoredPost.edges(held)), ({ observedAt }) => observedAt.epochMilliseconds)
      ),
      1000
    );
  });
});
