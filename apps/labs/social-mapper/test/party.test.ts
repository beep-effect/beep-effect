import * as Party from "@beep/party-domain/Party";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { PartyDraft, PartyProfile, ReferenceSet } from "@/core/party";

const first = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
const second = Sha256.Sha256Hex.make("ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb");
const third = Sha256.Sha256Hex.make("3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d");

const readSet = S.decodeUnknownOption(ReferenceSet);

describe("ReferenceSet", () => {
  it("starts with the one image Add Party asks for as its canonical", () => {
    const set = ReferenceSet.of(first);
    deepStrictEqual(set.canonical, first);
    deepStrictEqual(ReferenceSet.all(set), [first]);
  });

  it("refuses a canonical that is also listed among the others", () => {
    assertNone(readSet({ canonical: first, others: [first] }));
  });

  it("refuses the same reference twice among the others", () => {
    assertNone(readSet({ canonical: first, others: [second, second] }));
  });

  it("refuses a set with no canonical image", () => {
    assertNone(readSet({ others: [first] }));
  });

  it("keeps one canonical when another reference is promoted", () => {
    const set = ReferenceSet.add(ReferenceSet.add(ReferenceSet.of(first), second), third);
    const promoted = ReferenceSet.promote(set, third);
    assertSome(O.map(promoted, ReferenceSet.all), [third, first, second]);
  });

  it("promotes nothing that is not already a reference", () => {
    assertNone(ReferenceSet.promote(ReferenceSet.of(first), second));
  });

  it("adds an image already held as a no-op", () => {
    const set = ReferenceSet.add(ReferenceSet.of(first), first);
    deepStrictEqual(ReferenceSet.all(set), [first]);
  });

  it("will not remove the canonical image", () => {
    assertNone(ReferenceSet.remove(ReferenceSet.add(ReferenceSet.of(first), second), first));
  });

  it("removes another reference and keeps the canonical", () => {
    const set = ReferenceSet.add(ReferenceSet.of(first), second);
    assertSome(O.map(ReferenceSet.remove(set, second), ReferenceSet.all), [first]);
  });

  it("answers membership for the canonical and the others alike", () => {
    const set = ReferenceSet.add(ReferenceSet.of(first), second);
    assertTrue(ReferenceSet.has(set, first));
    assertTrue(ReferenceSet.has(set, second));
    assertFalse(ReferenceSet.has(set, third));
  });
});

describe("PartyProfile", () => {
  it("wraps an imported party without adding a handle or accounts", () => {
    const profile = PartyProfile.make({
      party: Party.Person.make({ id: PartyId.make(4), keys: [], label: "Dana" }),
      references: ReferenceSet.of(first),
    });
    deepStrictEqual(PartyProfile.id(profile), PartyId.make(4));
    assertSome(O.map(S.encodeOption(PartyProfile)(profile), R.keys), ["party", "references"]);
  });
});

describe("PartyDraft", () => {
  it("drafts each party kind without the id and keys the store assigns", () => {
    const read = S.decodeUnknownOption(PartyDraft);
    assertSome(O.map(read({ _tag: "Person", label: "Dana" }), PartyDraft.guards.Person), true);
    assertSome(
      O.map(
        read({ _tag: "CollectiveAgent", label: "The Band", collectiveKind: "team" }),
        PartyDraft.guards.CollectiveAgent
      ),
      true
    );
    assertNone(read({ _tag: "CollectiveAgent", label: "The Band" }));
  });
});

describe("every reference set the schema admits", () => {
  it.prop("holds its canonical once among its references", [Arbitrary.schema(ReferenceSet)], ([set]) => {
    const all = ReferenceSet.all(set);
    assertTrue(ReferenceSet.has(set, set.canonical));
    strictEqual(A.length(A.dedupe(all)), A.length(all));
  });

  it.prop(
    "keeps the same references whichever one is promoted, and never drops the canonical",
    [Arbitrary.schema(ReferenceSet)],
    ([set]) => {
      const members = A.sort(ReferenceSet.all(set), Str.Order);
      for (const asset of ReferenceSet.all(set)) {
        assertSome(
          O.map(ReferenceSet.promote(set, asset), (promoted) => A.sort(ReferenceSet.all(promoted), Str.Order)),
          members
        );
      }
      assertNone(ReferenceSet.remove(set, set.canonical));
    }
  );
});
