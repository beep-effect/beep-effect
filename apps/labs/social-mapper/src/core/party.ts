/**
 * Parties as the lab keeps them: an imported `Party` and the reference images
 * that show who it is.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Party from "@beep/party-domain/Party";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import type { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/party");

interface ReferenceShape {
  readonly canonical: Sha256.Sha256Hex;
  readonly others: ReadonlyArray<Sha256.Sha256Hex>;
}

const distinctReferences = S.makeFilter(
  ({ canonical, others }: ReferenceShape) => A.length(A.dedupe(A.prepend(others, canonical))) === A.length(others) + 1,
  $I.annote("DistinctReferences", {
    title: "Distinct reference images",
    description: "Each reference image appears once, and the canonical one is not also among the others.",
    message: "Expected every reference image to be a different asset.",
  })
);

const sameAsset = S.toEquivalence(Sha256.Sha256Hex);

/**
 * **Details**
 *
 * A party has one or more reference images and exactly one canonical: the
 * shape holds the canonical asset and the others, so a set with none, or with
 * two canonicals, cannot be written down. A face matcher reads the set.
 *
 * **Example** (Promote another reference to canonical)
 *
 * ```ts import.meta.vitest name="Promote another reference to canonical"
 * import { ReferenceSet } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as O from "effect/Option"
 *
 * const first = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const second = Sha256.Sha256Hex.make("ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb")
 * const set = ReferenceSet.add(ReferenceSet.of(first), second)
 * O.map(ReferenceSet.promote(set, second), ({ canonical }) => canonical) // => O.some(second)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReferenceSet extends S.Opaque<ReferenceSet, { readonly brand: unique symbol }>()(
  S.Struct({
    canonical: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The reference image that stands for the party." })),
    others: S.Array(Sha256.Sha256Hex).pipe(
      S.annotateKey({ description: "The remaining reference images, in the order they were added." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
  })
    .check(distinctReferences)
    .pipe($I.annoteSchema("ReferenceSet", { description: "The reference images of one party." }))
) {
  static readonly of = (canonical: Sha256.Sha256Hex): ReferenceSet => ReferenceSet.make({ canonical });

  static readonly all = ({ canonical, others }: ReferenceSet): A.NonEmptyReadonlyArray<Sha256.Sha256Hex> =>
    A.prepend(others, canonical);

  static readonly has = (set: ReferenceSet, asset: Sha256.Sha256Hex): boolean =>
    A.containsWith(sameAsset)(ReferenceSet.all(set), asset);

  static readonly add = (set: ReferenceSet, asset: Sha256.Sha256Hex): ReferenceSet =>
    ReferenceSet.has(set, asset)
      ? set
      : ReferenceSet.make({ canonical: set.canonical, others: A.append(set.others, asset) });

  static readonly promote = (set: ReferenceSet, asset: Sha256.Sha256Hex): O.Option<ReferenceSet> =>
    pipe(
      O.liftPredicate(asset, (candidate) => ReferenceSet.has(set, candidate)),
      O.map((canonical) =>
        ReferenceSet.make({
          canonical,
          others: A.filter(ReferenceSet.all(set), (other) => !sameAsset(other, canonical)),
        })
      )
    );

  static readonly remove = (set: ReferenceSet, asset: Sha256.Sha256Hex): O.Option<ReferenceSet> =>
    pipe(
      O.liftPredicate(set, ({ canonical }) => !sameAsset(canonical, asset)),
      O.map(({ canonical, others }) =>
        ReferenceSet.make({ canonical, others: A.filter(others, (other) => !sameAsset(other, asset)) })
      )
    );
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReferenceSet {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly canonical: string;
    readonly others?: ReadonlyArray<string>;
  }
}

/**
 * **Details**
 *
 * The party is the `@beep/party-domain` record, unchanged: it carries no
 * handle and no account list. Accounts reach a party through links.
 *
 * **Example** (Keep a person with one reference image)
 *
 * ```ts import.meta.vitest name="Keep a person with one reference image"
 * import { PartyProfile, ReferenceSet } from "@/core/party"
 * import * as Party from "@beep/party-domain/Party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const image = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const profile = PartyProfile.make({
 *   party: Party.Person.make({ id: PartyId.make(1), keys: [], label: "Dana" }),
 *   references: ReferenceSet.of(image),
 * })
 * PartyProfile.id(profile) // => PartyId.make(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PartyProfile extends S.Opaque<PartyProfile, { readonly brand: unique symbol }>()(
  S.Struct({
    party: Party.Party,
    references: ReferenceSet,
  }).pipe($I.annoteSchema("PartyProfile", { description: "A party and the reference images that show it." }))
) {
  static readonly id = ({ party }: PartyProfile): PartyId => party.id;
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PartyProfile {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly party: typeof Party.Party.Encoded;
    readonly references: ReferenceSet.Encoded;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class PersonDraft extends S.Opaque<PersonDraft, { readonly brand: unique symbol }>()(
  S.TaggedStruct("Person", { label: Party.Person.fields.label }).pipe(
    $I.annoteSchema("PersonDraft", { description: "A person the operator is adding." })
  )
) {}

export declare namespace PersonDraft {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "Person";
    readonly label: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class OrganizationDraft extends S.Opaque<OrganizationDraft, { readonly brand: unique symbol }>()(
  S.TaggedStruct("Organization", {
    label: Party.Organization.fields.label,
    orgKind: Party.Organization.fields.orgKind,
  }).pipe($I.annoteSchema("OrganizationDraft", { description: "An organisation the operator is adding." }))
) {}

export declare namespace OrganizationDraft {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "Organization";
    readonly label: string;
    readonly orgKind: string | null;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class CollectiveDraft extends S.Opaque<CollectiveDraft, { readonly brand: unique symbol }>()(
  S.TaggedStruct("CollectiveAgent", {
    label: Party.CollectiveAgent.fields.label,
    collectiveKind: Party.CollectiveAgent.fields.collectiveKind,
  }).pipe($I.annoteSchema("CollectiveDraft", { description: "A collective agent the operator is adding." }))
) {}

export declare namespace CollectiveDraft {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "CollectiveAgent";
    readonly collectiveKind: typeof Party.CollectiveKind.Encoded;
    readonly label: string;
  }
}

/**
 * **Details**
 *
 * A draft is a party without the id and keys the store assigns, so "Add
 * Party" is one write and not a series of claims.
 *
 * **Example** (Draft a person)
 *
 * ```ts import.meta.vitest name="Draft a person"
 * import { PartyDraft } from "@/core/party"
 *
 * const draft = PartyDraft.cases.Person.make({ label: "Dana" })
 * PartyDraft.guards.Organization(draft) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PartyDraft = S.Union([PersonDraft, OrganizationDraft, CollectiveDraft]).pipe(
  S.toTaggedUnion("_tag"),
  $I.annoteSchema("PartyDraft", { description: "A party the operator is adding, before the store keys it." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type PartyDraft = typeof PartyDraft.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PartyDraft {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = PersonDraft.Encoded | OrganizationDraft.Encoded | CollectiveDraft.Encoded;
}

/**
 * **Example** (Report a party that is not held)
 *
 * ```ts import.meta.vitest name="Report a party that is not held"
 * import { PartyNotFound } from "@/core/party"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * PartyNotFound.make({ party: PartyId.make(7) })._tag // => "PartyNotFound"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PartyNotFound extends S.TaggedError<PartyNotFound, { readonly brand: unique symbol }>($I`PartyNotFound`)(
  "PartyNotFound",
  { party: PartyId },
  $I.annoteError<PartyNotFound>("PartyNotFound", { description: "No party with this id is held." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PartyNotFound {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "PartyNotFound";
    readonly party: number;
  }
}

/**
 * **Example** (Refuse a reference image the lab does not hold)
 *
 * ```ts import.meta.vitest name="Refuse a reference image the lab does not hold"
 * import { ReferenceNotHeld } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * ReferenceNotHeld.make({ asset })._tag // => "ReferenceNotHeld"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ReferenceNotHeld extends S.TaggedError<ReferenceNotHeld, { readonly brand: unique symbol }>(
  $I`ReferenceNotHeld`
)(
  "ReferenceNotHeld",
  { asset: Sha256.Sha256Hex },
  $I.annoteError<ReferenceNotHeld>("ReferenceNotHeld", {
    description: "A reference image must be an asset the lab holds, and this one is not.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReferenceNotHeld {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "ReferenceNotHeld";
    readonly asset: string;
  }
}

/**
 * **Example** (Refuse to promote an image outside the set)
 *
 * ```ts import.meta.vitest name="Refuse to promote an image outside the set"
 * import { NotAReference } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * NotAReference.make({ party: PartyId.make(1), asset })._tag // => "NotAReference"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class NotAReference extends S.TaggedError<NotAReference, { readonly brand: unique symbol }>($I`NotAReference`)(
  "NotAReference",
  { party: PartyId, asset: Sha256.Sha256Hex },
  $I.annoteError<NotAReference>("NotAReference", { description: "The asset is not a reference image of the party." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace NotAReference {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "NotAReference";
    readonly asset: string;
    readonly party: number;
  }
}

/**
 * **Details**
 *
 * A party always keeps a canonical image, so removing it fails until another
 * reference is made canonical.
 *
 * **Example** (Refuse to remove the canonical image)
 *
 * ```ts import.meta.vitest name="Refuse to remove the canonical image"
 * import { CanonicalRemoval } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * CanonicalRemoval.make({ party: PartyId.make(1), asset })._tag // => "CanonicalRemoval"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CanonicalRemoval extends S.TaggedError<CanonicalRemoval, { readonly brand: unique symbol }>(
  $I`CanonicalRemoval`
)(
  "CanonicalRemoval",
  { party: PartyId, asset: Sha256.Sha256Hex },
  $I.annoteError<CanonicalRemoval>("CanonicalRemoval", {
    description: "The canonical reference image cannot be removed while it is canonical.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace CanonicalRemoval {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "CanonicalRemoval";
    readonly asset: string;
    readonly party: number;
  }
}

/**
 * **Details**
 *
 * Nothing but the operator creates a party, and creating one takes the
 * reference image it starts with. Every method returns the profile as it
 * stands after the write.
 *
 * **Example** (Add a person with one reference image)
 *
 * ```ts import.meta.vitest name="Add a person with one reference image"
 * import { Parties, PartyDraft } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as Effect from "effect/Effect"
 *
 * const image = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const added = Effect.gen(function* () {
 *   const parties = yield* Parties
 *   return yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana" }), image)
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Parties extends Context.Service<
  Parties,
  {
    readonly create: (
      draft: PartyDraft,
      reference: Sha256.Sha256Hex
    ) => Effect.Effect<PartyProfile, ReferenceNotHeld | StorageFailed>;
    readonly list: Effect.Effect<ReadonlyArray<PartyProfile>, StorageFailed>;
    readonly get: (party: PartyId) => Effect.Effect<O.Option<PartyProfile>, StorageFailed>;
    readonly relabel: (party: PartyId, label: string) => Effect.Effect<PartyProfile, PartyNotFound | StorageFailed>;
    readonly addReference: (
      party: PartyId,
      asset: Sha256.Sha256Hex
    ) => Effect.Effect<PartyProfile, PartyNotFound | ReferenceNotHeld | StorageFailed>;
    readonly setCanonical: (
      party: PartyId,
      asset: Sha256.Sha256Hex
    ) => Effect.Effect<PartyProfile, PartyNotFound | NotAReference | StorageFailed>;
    readonly removeReference: (
      party: PartyId,
      asset: Sha256.Sha256Hex
    ) => Effect.Effect<PartyProfile, PartyNotFound | NotAReference | CanonicalRemoval | StorageFailed>;
  }
>()($I`Parties`) {}
