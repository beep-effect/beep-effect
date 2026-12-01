/**
 * The `PartyRelabel` operation of the party contract: rename a party.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Party from "@beep/party-domain/Party";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { PartyNotFound, PartyProfile } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/PartyRelabel");

/**
 * **Example** (Rename a party)
 *
 * ```ts import.meta.vitest name="Rename a party (PartyRelabel)"
 * import { Payload } from "@/core/rpcs/PartyRelabel/PartyRelabel.contract"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * Payload.make({ party: PartyId.make(1), label: "Dana R." }).label // => "Dana R."
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    label: Party.Person.fields.label.pipe(
      S.annotateKey({ description: "The name the party is shown under from now on." })
    ),
  }).pipe($I.annoteSchema("Payload", { description: "The party to rename and its new label." }))
) {}

/**
 * **Example** (Report a party to rename that is not held)
 *
 * ```ts import.meta.vitest name="Report a party to rename that is not held (PartyRelabel)"
 * import { Failure } from "@/core/rpcs/PartyRelabel/PartyRelabel.contract"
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
  $I.annoteSchema("Failure", { description: "Why the party could not be renamed." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Renames the party and answers with its profile as it now stands.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the PartyRelabel operation's tag"
 * import { Contract } from "@/core/rpcs/PartyRelabel/PartyRelabel.contract"
 *
 * Contract._tag // => "PartyRelabel"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("PartyRelabel", {
  payload: Payload,
  success: PartyProfile,
  error: Failure,
});

export { PartyProfile as Success } from "../../party.ts";
