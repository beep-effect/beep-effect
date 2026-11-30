/**
 * The `PartyCreate` operation of the party contract: add a party with the picture that shows it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { UnsupportedMedia } from "../../asset.ts";
import { PartyDraft, PartyProfile, ReferenceNotHeld } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/PartyCreate");

/**
 * **Details**
 *
 * The picture travels as base64 on the wire and arrives as bytes.
 *
 * **Example** (Add a person with a picture)
 *
 * ```ts import.meta.vitest name="Add a person with a picture (PartyCreate)"
 * import { PartyDraft } from "@/core/party"
 * import { Payload } from "@/core/rpcs/PartyCreate/PartyCreate.contract"
 *
 * const payload = Payload.make({
 *   draft: PartyDraft.cases.Person.make({ label: "Dana" }),
 *   image: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
 * })
 * payload.draft.label // => "Dana"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    draft: PartyDraft.pipe(S.annotateKey({ description: "The party to add, before the store keys it." })),
    image: S.Uint8ArrayFromBase64.pipe(
      S.annotateKey({ description: "The bytes of the first reference image, which becomes canonical." })
    ),
  }).pipe($I.annoteSchema("Payload", { description: "The party to add and the picture that shows it." }))
) {}

/**
 * **Example** (Tell bytes that are no picture from a broken store)
 *
 * ```ts import.meta.vitest name="Tell bytes that are no picture from a broken store (PartyCreate)"
 * import { UnsupportedMedia } from "@/core/asset"
 * import { Failure } from "@/core/rpcs/PartyCreate/PartyCreate.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(UnsupportedMedia.make({ detail: "not an image" })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([UnsupportedMedia, ReferenceNotHeld, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the party could not be added." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Stores the picture, adds the party with it as the canonical reference and answers with the profile.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the PartyCreate operation's tag"
 * import { Contract } from "@/core/rpcs/PartyCreate/PartyCreate.contract"
 *
 * Contract._tag // => "PartyCreate"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("PartyCreate", {
  payload: Payload,
  success: PartyProfile,
  error: Failure,
});

export { PartyProfile as Success } from "../../party.ts";
