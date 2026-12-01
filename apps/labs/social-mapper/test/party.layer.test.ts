import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Str from "effect/String";
import { AssetOrigin, Assets } from "@/core/asset";
import { Parties, PartyDraft, PartyProfile, ReferenceSet } from "@/core/party";
import { looks, png, TempStore } from "./store.layer.ts";

const upload = AssetOrigin.cases.upload.make({});

const absent = Sha256.Sha256Hex.make(Str.repeat(64)("0"));

const held = Effect.fn("held")(function* (salt: number) {
  const assets = yield* Assets;
  const { asset } = yield* assets.ingest(png(salt, looks.flat), upload);
  return asset.id;
});

const person = PartyDraft.cases.Person.make({ label: "Dana" });

describe("Parties", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("creates a party with its canonical reference and lists and reads it back", () =>
      Effect.gen(function* () {
        const parties = yield* Parties;
        const reference = yield* held(1);
        const created = yield* parties.create(person, reference);
        strictEqual(PartyProfile.id(created), PartyId.make(1));
        deepStrictEqual(created.references, ReferenceSet.of(reference));
        const organisation = yield* parties.create(
          PartyDraft.cases.Organization.make({ label: "Studio", orgKind: O.none() }),
          reference
        );
        const collective = yield* parties.create(
          PartyDraft.cases.CollectiveAgent.make({ label: "Duo", collectiveKind: "team" }),
          reference
        );
        strictEqual(organisation.party._tag, "Organization");
        strictEqual(collective.party._tag, "CollectiveAgent");
        const listed = yield* parties.list;
        deepStrictEqual(A.map(listed, PartyProfile.id), [PartyId.make(1), PartyId.make(2), PartyId.make(3)]);
        const found = yield* parties.get(PartyId.make(1));
        assertSome(found, created);
        const unknown = yield* parties.get(PartyId.make(9));
        assertNone(unknown);
      })
    );

    it.effect("refuses a reference image the lab does not hold", () =>
      Effect.gen(function* () {
        const parties = yield* Parties;
        const error = yield* Effect.flip(parties.create(person, absent));
        strictEqual(error._tag, "ReferenceNotHeld");
      })
    );

    it.effect("relabels a party and fails for one that is not held", () =>
      Effect.gen(function* () {
        const parties = yield* Parties;
        const reference = yield* held(1);
        const created = yield* parties.create(person, reference);
        const renamed = yield* parties.relabel(PartyProfile.id(created), "Dana Lee");
        strictEqual(renamed.party.label, "Dana Lee");
        const missing = yield* Effect.flip(parties.relabel(PartyId.make(9), "Nobody"));
        strictEqual(missing._tag, "PartyNotFound");
        const empty = yield* Effect.flip(parties.relabel(PartyProfile.id(created), ""));
        strictEqual(empty._tag, "StorageFailed");
      })
    );

    it.effect("adds, promotes and removes reference images in order", () =>
      Effect.gen(function* () {
        const parties = yield* Parties;
        const first = yield* held(1);
        const second = yield* held(2);
        const third = yield* held(3);
        const created = yield* parties.create(person, first);
        const id = PartyProfile.id(created);
        yield* parties.addReference(id, second);
        const added = yield* parties.addReference(id, third);
        deepStrictEqual(ReferenceSet.all(added.references), [first, second, third]);
        const again = yield* parties.addReference(id, second);
        deepStrictEqual(again.references, added.references);
        const promoted = yield* parties.setCanonical(id, third);
        deepStrictEqual(ReferenceSet.all(promoted.references), [third, first, second]);
        const removed = yield* parties.removeReference(id, first);
        deepStrictEqual(ReferenceSet.all(removed.references), [third, second]);
      })
    );

    it.effect("reports every typed failure of the reference operations", () =>
      Effect.gen(function* () {
        const parties = yield* Parties;
        const first = yield* held(1);
        const other = yield* held(2);
        const created = yield* parties.create(person, first);
        const id = PartyProfile.id(created);
        strictEqual((yield* Effect.flip(parties.addReference(PartyId.make(9), other)))._tag, "PartyNotFound");
        strictEqual((yield* Effect.flip(parties.addReference(id, absent)))._tag, "ReferenceNotHeld");
        strictEqual((yield* Effect.flip(parties.setCanonical(id, other)))._tag, "NotAReference");
        strictEqual((yield* Effect.flip(parties.setCanonical(PartyId.make(9), other)))._tag, "PartyNotFound");
        strictEqual((yield* Effect.flip(parties.removeReference(id, other)))._tag, "NotAReference");
        strictEqual((yield* Effect.flip(parties.removeReference(id, first)))._tag, "CanonicalRemoval");
        strictEqual((yield* Effect.flip(parties.removeReference(PartyId.make(9), first)))._tag, "PartyNotFound");
      })
    );
  });
});
