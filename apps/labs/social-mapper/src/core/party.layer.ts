/**
 * The `Parties` store over the party-model database.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Party from "@beep/party-domain/Party";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { decodeRows, LibraryDatabase, stored } from "./database.ts";
import {
  CanonicalRemoval,
  NotAReference,
  Parties,
  PartyDraft,
  PartyNotFound,
  PartyProfile,
  ReferenceNotHeld,
  ReferenceSet,
} from "./party.ts";

const PartyRow = S.Struct({ id: PartyId, body: S.fromJsonString(S.Unknown) });

const ReferenceRow = S.Struct({ party: PartyId, asset: Sha256.Sha256Hex, canonical: S.Int });

const Next = S.Struct({ next: S.Int });

const Held = S.Struct({ id: Sha256.Sha256Hex });

const readProfile = S.decodeUnknownEffect(PartyProfile);

const readParty = S.decodeUnknownEffect(Party.Party);

const encodeParty = S.encodeUnknownEffect(Party.Party);

const encodeBody = S.encodeEffect(S.fromJsonString(Party.Party));

const drafted = (id: PartyId, draft: PartyDraft): Party.Party =>
  PartyDraft.match(draft, {
    Person: ({ label }) => Party.Person.make({ id, keys: [], label }),
    Organization: ({ label, orgKind }) => Party.Organization.make({ id, keys: [], label, orgKind }),
    CollectiveAgent: ({ label, collectiveKind }) => Party.CollectiveAgent.make({ id, keys: [], label, collectiveKind }),
  });

const isCanonical = ({ canonical }: typeof ReferenceRow.Type) => canonical === 1;

/**
 * **Details**
 *
 * A party is a row of `parties` holding the encoded `Party`, keyed by its
 * `PartyId`, which the store allocates as one more than the highest held.
 * Its reference images are rows of `party_references`, one marked canonical,
 * the rest in the order they were added. A reference must name an asset the
 * lab already holds.
 *
 * **Example** (Provide the party store)
 *
 * ```ts import.meta.vitest name="Provide the party store"
 * import { PartiesLayer } from "@/core/party.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(PartiesLayer) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const PartiesLayer: Layer.Layer<Parties, never, LibraryDatabase> = Layer.effect(
  Parties,
  Effect.gen(function* () {
    const { sql, transaction } = yield* LibraryDatabase;
    const partyRows = decodeRows(PartyRow);
    const referenceRows = decodeRows(ReferenceRow);

    const assemble = (references: ReadonlyArray<typeof ReferenceRow.Type>) => (row: typeof PartyRow.Type) =>
      stored(
        readProfile({
          party: row.body,
          references: {
            canonical: O.getOrNull(O.map(A.findFirst(references, isCanonical), ({ asset }) => asset)),
            others: A.map(
              A.filter(references, (reference) => !isCanonical(reference)),
              ({ asset }) => asset
            ),
          },
        })
      );

    const list = Effect.gen(function* () {
      const parties = yield* partyRows(sql`SELECT id, body FROM parties ORDER BY id`);
      const references = yield* referenceRows(
        sql`SELECT party, asset, canonical FROM party_references ORDER BY party, position`
      );
      return yield* Effect.forEach(
        parties,
        (row) => assemble(A.filter(references, ({ party }) => PartyId.equivalence(party, row.id)))(row),
        { concurrency: 1 }
      );
    }).pipe(Effect.withSpan("Parties.list"));

    const get = Effect.fn("Parties.get")(function* (party: PartyId) {
      const rows = yield* partyRows(sql`SELECT id, body FROM parties WHERE id = ${party}`);
      const references = yield* referenceRows(
        sql`SELECT party, asset, canonical FROM party_references WHERE party = ${party} ORDER BY position`
      );
      return yield* Effect.transposeOption(O.map(A.head(rows), assemble(references)));
    });

    const held = Effect.fn("Parties.held")(function* (party: PartyId) {
      const profile = yield* get(party);
      return yield* Effect.fromOption(profile).pipe(Effect.mapError(() => PartyNotFound.make({ party })));
    });

    const requireAsset = Effect.fn("Parties.requireAsset")(function* (asset: Sha256.Sha256Hex) {
      const rows = yield* decodeRows(Held)(sql`SELECT id FROM assets WHERE id = ${asset}`);
      return yield* Effect.fromOption(A.head(rows)).pipe(Effect.mapError(() => ReferenceNotHeld.make({ asset })));
    });

    const requireReference = (profile: PartyProfile, asset: Sha256.Sha256Hex) =>
      ReferenceSet.has(profile.references, asset)
        ? Effect.succeed(profile)
        : Effect.fail(NotAReference.make({ party: PartyProfile.id(profile), asset }));

    const create = Effect.fn("Parties.create")(function* (draft: PartyDraft, reference: Sha256.Sha256Hex) {
      return yield* transaction(
        Effect.gen(function* () {
          yield* requireAsset(reference);
          const next = yield* decodeRows(Next)(sql`SELECT COALESCE(MAX(id), 0) + 1 AS next FROM parties`).pipe(
            Effect.map(flow(A.head, O.match({ onNone: () => 1, onSome: ({ next }) => next })))
          );
          const party = drafted(PartyId.make(next), draft);
          const body = yield* stored(encodeBody(party));
          yield* stored(sql`INSERT INTO parties (id, body) VALUES (${party.id}, ${body})`);
          yield* stored(
            sql`INSERT INTO party_references (party, asset, canonical, position) VALUES (${party.id}, ${reference}, 1, 0)`
          );
          return PartyProfile.make({ party, references: ReferenceSet.of(reference) });
        })
      );
    });

    const relabel = Effect.fn("Parties.relabel")(function* (party: PartyId, label: string) {
      return yield* transaction(
        Effect.gen(function* () {
          const profile = yield* held(party);
          const encoded = yield* stored(encodeParty(profile.party));
          const next = yield* stored(readParty({ ...encoded, label }));
          const body = yield* stored(encodeBody(next));
          yield* stored(sql`UPDATE parties SET body = ${body} WHERE id = ${party}`);
          return yield* held(party);
        })
      );
    });

    const addReference = Effect.fn("Parties.addReference")(function* (party: PartyId, asset: Sha256.Sha256Hex) {
      return yield* transaction(
        Effect.gen(function* () {
          const profile = yield* held(party);
          yield* requireAsset(asset);
          yield* Effect.when(
            stored(
              sql`INSERT INTO party_references (party, asset, canonical, position)
                SELECT ${party}, ${asset}, 0, COALESCE(MAX(position), 0) + 1 FROM party_references WHERE party = ${party}`
            ),
            Effect.sync(() => !ReferenceSet.has(profile.references, asset))
          );
          return yield* held(party);
        })
      );
    });

    const setCanonical = Effect.fn("Parties.setCanonical")(function* (party: PartyId, asset: Sha256.Sha256Hex) {
      return yield* transaction(
        Effect.gen(function* () {
          yield* Effect.flatMap(held(party), (profile) => requireReference(profile, asset));
          yield* stored(
            sql`UPDATE party_references SET canonical = CASE WHEN asset = ${asset} THEN 1 ELSE 0 END WHERE party = ${party}`
          );
          return yield* held(party);
        })
      );
    });

    const removeReference = Effect.fn("Parties.removeReference")(function* (party: PartyId, asset: Sha256.Sha256Hex) {
      return yield* transaction(
        Effect.gen(function* () {
          const profile = yield* Effect.flatMap(held(party), (found) => requireReference(found, asset));
          yield* Effect.fromOption(ReferenceSet.remove(profile.references, asset)).pipe(
            Effect.mapError(() => CanonicalRemoval.make({ party, asset }))
          );
          yield* stored(sql`DELETE FROM party_references WHERE party = ${party} AND asset = ${asset}`);
          return yield* held(party);
        })
      );
    });

    return { create, list, get, relabel, addReference, setCanonical, removeReference };
  })
);
