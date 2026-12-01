/**
 * What the operator types into the window's forms, and how it becomes the
 * payload of an operation: a party draft from a kind and a label, and an
 * account query from an address or a handle.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Identifier from "@beep/party-domain/Identifier";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Effect from "effect/Effect";
import { dual, flow } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { AccountQuery } from "@/core/account";
import { ReviewState } from "@/core/depiction";
import { CollectionLocatorFromUrl, Platform } from "@/core/locator";
import { PartyDraft } from "@/core/party";
import { PictureUnreadable } from "./Upload.ts";

const $I = $SocialMapperId.create("client/Forms");

/**
 * **Example** (Offer the three kinds of party)
 *
 * ```ts import.meta.vitest name="Offer the three kinds of party"
 * import { PartyKind } from "@/client/Forms"
 *
 * PartyKind.literals // => ["Person", "Organization", "CollectiveAgent"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PartyKind = LiteralKit(["Person", "Organization", "CollectiveAgent"]).pipe(
  $I.annoteSchema("PartyKind", { description: "The kind of party the operator is adding." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type PartyKind = typeof PartyKind.Type;

/**
 * **Example** (Say a party has no name)
 *
 * ```ts import.meta.vitest name="Say a party has no name"
 * import { LabelMissing } from "@/client/Forms"
 *
 * LabelMissing.make({})._tag // => "LabelMissing"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class LabelMissing extends S.TaggedError<LabelMissing, { readonly brand: unique symbol }>($I`LabelMissing`)(
  "LabelMissing",
  {},
  $I.annoteError<LabelMissing>("LabelMissing", { description: "A party needs a name, and none was typed." })
) {}

/**
 * **Example** (Say no picture was chosen)
 *
 * ```ts import.meta.vitest name="Say no picture was chosen"
 * import { PictureMissing } from "@/client/Forms"
 *
 * PictureMissing.make({})._tag // => "PictureMissing"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PictureMissing extends S.TaggedError<PictureMissing, { readonly brand: unique symbol }>(
  $I`PictureMissing`
)(
  "PictureMissing",
  {},
  $I.annoteError<PictureMissing>("PictureMissing", {
    description: "A party starts with a reference image, and none was chosen.",
  })
) {}

/**
 * **Example** (Refuse text that names no account)
 *
 * ```ts import.meta.vitest name="Refuse text that names no account"
 * import { EntryUnreadable } from "@/client/Forms"
 *
 * EntryUnreadable.make({ text: "hello" }).text // => "hello"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class EntryUnreadable extends S.TaggedError<EntryUnreadable, { readonly brand: unique symbol }>(
  $I`EntryUnreadable`
)(
  "EntryUnreadable",
  { text: S.String },
  $I.annoteError<EntryUnreadable>("EntryUnreadable", {
    description: "The text is neither the address of a listing the lab maps nor a handle.",
  })
) {}

const organisation = (label: string) => ({ _tag: "Organization", label, orgKind: null });

const collective = (label: string) => ({ _tag: "CollectiveAgent", label, collectiveKind: "other" });

const person = (label: string) => ({ _tag: "Person", label });

const decodeDraft = S.decodeUnknownEffect(PartyDraft);

/**
 * Makes the draft of a party from the kind the operator chose and the name
 * they typed.
 *
 * **Details**
 *
 * The name is trimmed. An organisation starts with no kind of organisation
 * and a collective as `other`; the window asks for neither.
 *
 * **Example** (Draft a collective)
 *
 * ```ts import.meta.vitest name="Draft a collective"
 * import { draftOf } from "@/client/Forms"
 * import * as Effect from "effect/Effect"
 *
 * const draft = draftOf("CollectiveAgent", " The Band ")
 * Effect.map(draft, ({ label }) => label)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const draftOf: {
  (label: string): (kind: PartyKind) => Effect.Effect<PartyDraft, LabelMissing>;
  (kind: PartyKind, label: string): Effect.Effect<PartyDraft, LabelMissing>;
} = dual(2, (kind: PartyKind, label: string): Effect.Effect<PartyDraft, LabelMissing> => {
  const named = Str.trim(label);
  return decodeDraft(
    PartyKind.match(kind, {
      Person: () => person(named),
      Organization: () => organisation(named),
      CollectiveAgent: () => collective(named),
    })
  ).pipe(Effect.mapError(() => LabelMissing.make({})));
});

/**
 * **Example** (Ask for an account by its handle)
 *
 * ```ts import.meta.vitest name="Ask for an account by its handle"
 * import { EntryKind } from "@/client/Forms"
 *
 * EntryKind.is.handle("handle") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const EntryKind = LiteralKit(["url", "handle"]).pipe(
  $I.annoteSchema("EntryKind", { description: "Whether the operator types an address or a handle." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type EntryKind = typeof EntryKind.Type;

/**
 * **Example** (Type a handle on Instagram)
 *
 * ```ts import.meta.vitest name="Type a handle on Instagram"
 * import { AccountEntry } from "@/client/Forms"
 *
 * AccountEntry.make({ by: "handle", text: "@dana", platform: "instagram" }).platform // => "instagram"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountEntry extends S.Opaque<AccountEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    by: EntryKind,
    text: S.String.pipe(S.annotateKey({ description: "What the operator typed." })),
    platform: Platform.pipe(S.annotateKey({ description: "The site a handle is on; an address names its own." })),
  }).pipe($I.annoteSchema("AccountEntry", { description: "The account form as the operator left it." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountEntry {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly by: "url" | "handle";
    readonly platform: Platform.Encoded;
    readonly text: string;
  }
}

const located = S.decodeEffect(CollectionLocatorFromUrl);

const handled = flow(
  Str.replace(/^@/, ""),
  Identifier.normalizeUsernameHandle,
  Effect.flatMap(S.decodeUnknownEffect(Identifier.NormalizedHandle))
);

/**
 * Reads the account form into the query `AccountResolve` takes.
 *
 * **Details**
 *
 * An address must be one of a listing the lab maps; a handle loses a leading
 * `@` and is normalised the way the account store keys it.
 *
 * **Example** (Ask for an account by address)
 *
 * ```ts import.meta.vitest name="Ask for an account by address"
 * import { AccountEntry, queryOf } from "@/client/Forms"
 * import * as Effect from "effect/Effect"
 *
 * const query = queryOf(AccountEntry.make({ by: "url", text: "https://www.instagram.com/dana", platform: "instagram" }))
 * Effect.map(query, ({ by }) => by)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const queryOf = ({ by, platform, text }: AccountEntry): Effect.Effect<AccountQuery, EntryUnreadable> => {
  const typed = Str.trim(text);
  return EntryKind.match(by, {
    url: () => Effect.map(located(typed), (locator) => AccountQuery.cases.url.make({ locator })),
    handle: () => Effect.map(handled(typed), (handle) => AccountQuery.cases.handle.make({ platform, handle })),
  }).pipe(Effect.mapError(() => EntryUnreadable.make({ text: typed })));
};

/**
 * **Example** (Name the fields of the add-party dialog)
 *
 * ```ts import.meta.vitest name="Name the fields of the add-party dialog"
 * import { DialogField } from "@/client/Forms"
 *
 * DialogField.literals // => ["name", "picture"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const DialogField = LiteralKit(["name", "picture"]).pipe(
  $I.annoteSchema("DialogField", { description: "A field of the add-party dialog that a refusal can belong to." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type DialogField = typeof DialogField.Type;

const isPictureFault = S.is(S.Union([PictureMissing, PictureUnreadable]));

/**
 * The dialog field a refusal of the add-party dialog belongs to, or none for
 * a refusal of the whole form.
 *
 * **Example** (Place a missing name under the Name field)
 *
 * ```ts import.meta.vitest name="Place a missing name under the Name field"
 * import { fieldOf, LabelMissing } from "@/client/Forms"
 * import * as O from "effect/Option"
 *
 * O.getOrNull(fieldOf(LabelMissing.make({}))) // => "name"
 * ```
 *
 * @category destructors
 * @since 0.0.0
 */
export const fieldOf = (refusal: unknown): O.Option<DialogField> =>
  Match.value(refusal).pipe(
    Match.when(S.is(LabelMissing), () => O.some(DialogField.Enum.name)),
    Match.when(isPictureFault, () => O.some(DialogField.Enum.picture)),
    Match.orElse(O.none<DialogField>)
  );

const ReferenceAdd = S.TaggedStruct("add", {
  file: S.instanceOf(File).pipe(S.annotateKey({ description: "The picture the operator chose." })),
}).pipe($I.annoteSchema("ReferenceAdd", { description: "Add a chosen picture to a party's reference images." }));

const ReferenceCanonical = S.TaggedStruct("canonical", {
  asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The reference image to make canonical." })),
}).pipe(
  $I.annoteSchema("ReferenceCanonical", { description: "Make one reference image the canonical one of a party." })
);

const ReferencePromote = S.TaggedStruct("promote", {
  asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The held picture to add as a reference image." })),
}).pipe(
  $I.annoteSchema("ReferencePromote", {
    description: "Add a picture the lab already holds to a party's reference images.",
  })
);

const ReferenceDrop = S.TaggedStruct("remove", {
  asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The reference image to drop." })),
}).pipe($I.annoteSchema("ReferenceDrop", { description: "Drop one reference image of a party." }));

/**
 * **Example** (Ask to make an image canonical)
 *
 * ```ts import.meta.vitest name="Ask to make an image canonical"
 * import { ReferenceEdit } from "@/client/Forms"
 * import * as Sha256 from "@beep/schema/Sha256"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * ReferenceEdit.cases.canonical.make({ asset })._tag // => "canonical"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ReferenceEdit = S.Union([ReferenceAdd, ReferenceCanonical, ReferencePromote, ReferenceDrop]).pipe(
  S.toTaggedUnion("_tag"),
  $I.annoteSchema("ReferenceEdit", {
    description: "One change to a party's reference images, discriminated by `_tag`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type ReferenceEdit = typeof ReferenceEdit.Type;

/**
 * **Details**
 *
 * `unjudged` asks to clear the verdict; `depicted` and `absent` ask to
 * store that verdict by hand.
 *
 * **Example** (Ask to mark a picture as showing the party)
 *
 * ```ts import.meta.vitest name="Ask to mark a picture as showing the party"
 * import { Ruling } from "@/client/Forms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * Ruling.make({ party: PartyId.make(1), state: "depicted" }).state // => "depicted"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Ruling extends S.Opaque<Ruling, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    state: ReviewState.pipe(S.annotateKey({ description: "Where the operator puts the picture." })),
  }).pipe($I.annoteSchema("Ruling", { description: "The operator's call on one picture of a party's review." }))
) {}
