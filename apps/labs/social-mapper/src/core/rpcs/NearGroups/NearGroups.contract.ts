/**
 * The `NearGroups` operation of the party contract: list the near-duplicate groups among a party's pictures.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { DuplicateGroup } from "../../duplicate.ts";
import { PartyNotFound } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/NearGroups");

/**
 * **Example** (Name the party whose pictures are grouped)
 *
 * ```ts import.meta.vitest name="Name the party whose pictures are grouped (NearGroups)"
 * import { Payload } from "@/core/rpcs/NearGroups/NearGroups.contract"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * Payload.make({ party: PartyId.make(1) }).party // => PartyId.make(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
  }).pipe($I.annoteSchema("Payload", { description: "The party whose pictures are grouped." }))
) {}

/**
 * **Example** (Accept a party with no near duplicates)
 *
 * ```ts import.meta.vitest name="Accept a party with no near duplicates (NearGroups)"
 * import { Success } from "@/core/rpcs/NearGroups/NearGroups.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Success)([]) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Success = S.Array(DuplicateGroup).pipe(
  $I.annoteSchema("Success", {
    description:
      "Each group of the party's pictures judged to be the same picture, led by its best copy, with every copy's uses and verdict.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Success = typeof Success.Type;

/**
 * **Example** (Report a party to group that is not held)
 *
 * ```ts import.meta.vitest name="Report a party to group that is not held (NearGroups)"
 * import { Failure } from "@/core/rpcs/NearGroups/NearGroups.contract"
 * import { PartyNotFound } from "@/core/party"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(PartyNotFound.make({ party: PartyId.make(7) })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([PartyNotFound, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the groups could not be read." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Groups the party's reviewed pictures, references and depictions by perceptual hash, each copy with its posts and verdict.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the NearGroups operation's tag"
 * import { Contract } from "@/core/rpcs/NearGroups/NearGroups.contract"
 *
 * Contract._tag // => "NearGroups"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("NearGroups", {
  payload: Payload,
  success: Success,
  error: Failure,
});
