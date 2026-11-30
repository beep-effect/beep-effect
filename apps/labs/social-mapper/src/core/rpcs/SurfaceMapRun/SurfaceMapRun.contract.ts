/**
 * The `SurfaceMapRun` operation of the party contract: start a run over one surface.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { AccountNotFound } from "../../account.ts";
import { MapMode } from "../../runs.ts";
import { StorageFailed } from "../../storage.ts";
import { SurfaceBusy, SurfaceUnaddressable } from "../../surface.runs.ts";
import { Surface, SurfaceKey } from "../../surface.ts";

const $I = $SocialMapperId.create("core/rpcs/SurfaceMapRun");

/**
 * **Example** (Ask for a run that stops at known posts)
 *
 * ```ts import.meta.vitest name="Ask for a run that stops at known posts (SurfaceMapRun)"
 * import { Payload } from "@/core/rpcs/SurfaceMapRun/SurfaceMapRun.contract"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * Payload.make({
 *   key: SurfaceKey.make({ account: Ids.AccountId.make("party-acct:redgifs:1"), listing: SurfaceListing.cases.redgifs.make({}) }),
 *   mode: "incremental",
 * }).mode // => "incremental"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    key: SurfaceKey,
    mode: MapMode,
  }).pipe($I.annoteSchema("Payload", { description: "The surface to read and how much of it." }))
) {}

/**
 * **Example** (Tell a busy surface from an unknown account)
 *
 * ```ts import.meta.vitest name="Tell a busy surface from an unknown account (SurfaceMapRun)"
 * import { Failure } from "@/core/rpcs/SurfaceMapRun/SurfaceMapRun.contract"
 * import { AccountNotFound } from "@/core/account"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(AccountNotFound.make({ account: Ids.AccountId.make("party-acct:redgifs:1") })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([SurfaceBusy, SurfaceUnaddressable, AccountNotFound, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why a run could not be started." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Starts a run and answers at once with the surface as the run begins; `SurfaceMapWatch` follows it.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the SurfaceMapRun operation's tag"
 * import { Contract } from "@/core/rpcs/SurfaceMapRun/SurfaceMapRun.contract"
 *
 * Contract._tag // => "SurfaceMapRun"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("SurfaceMapRun", {
  payload: Payload,
  success: Surface,
  error: Failure,
});

export { Surface as Success } from "../../surface.ts";
