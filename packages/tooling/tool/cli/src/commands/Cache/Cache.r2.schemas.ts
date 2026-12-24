/**
 * Request and receipt schemas for R2 fleet enrollment.
 *
 * **Details**
 * Ported from the retired `infra/r2-cache/fleet.py`. Field names keep the
 * Python spelling (`recorded_utc`, `exit_code`).
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Cache/Cache.r2.schemas");

/**
 * Fleet enrollment status of one checkout.
 *
 * **Example** (Check a status)
 * ```ts
 * import { CacheR2FleetStatus } from "@beep/repo-cli/test/Cache"
 * console.assert(CacheR2FleetStatus.is.enrolled("enrolled"))
 * ```
 *
 * @internal
 * @category schemas
 * @since 0.0.0
 */
export const CacheR2FleetStatus = LiteralKit(["planned", "legacy-use-beep-turbo", "enrolled", "blocked"]).pipe(
  $I.annoteSchema("CacheR2FleetStatus", {
    description: "Plan, unsupported historical resolver, applied enrollment, or failed enrollment.",
  })
);

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export type CacheR2FleetStatus = typeof CacheR2FleetStatus.Type;

/**
 * One checkout row of the fleet enrollment receipt.
 *
 * **Example** (Inspect the cache mode field)
 * ```ts
 * import { CacheR2FleetRow } from "@beep/repo-cli/test/Cache"
 * console.assert("mode" in CacheR2FleetRow.fields)
 * ```
 *
 * @internal
 * @category schemas
 * @since 0.0.0
 */
export class CacheR2FleetRow extends S.Opaque<CacheR2FleetRow, { readonly brand: unique symbol }>()(
  S.Struct({
    checkout: S.String,
    head: S.String,
    mode: S.Literals(["local:rw,remote:rw", "local:rw,remote:r"]),
    status: CacheR2FleetStatus,
    exit_code: S.Int.pipe(S.optionalKey),
  }).pipe(
    $I.annoteSchema("CacheR2FleetRow", {
      description: "Checkout path, HEAD, selected cache mode and enrollment status; never credentials or refs.",
    })
  )
) {}

/**
 * Private sanitized fleet enrollment receipt.
 *
 * **Example** (Inspect the applied flag)
 * ```ts
 * import { CacheR2FleetReceipt } from "@beep/repo-cli/test/Cache"
 * console.assert("applied" in CacheR2FleetReceipt.fields)
 * ```
 *
 * @internal
 * @category schemas
 * @since 0.0.0
 */
export class CacheR2FleetReceipt extends S.Opaque<CacheR2FleetReceipt, { readonly brand: unique symbol }>()(
  S.Struct({ recorded_utc: S.String, applied: S.Boolean, checkouts: S.Array(CacheR2FleetRow) }).pipe(
    $I.annoteSchema("CacheR2FleetReceipt", {
      description: "Recorded time, apply flag and per-checkout rows of one fleet enrollment run.",
    })
  )
) {}

/**
 * Inputs of one fleet enrollment run.
 *
 * **Example** (Plan a projects directory)
 * ```ts
 * import { CacheR2FleetRequest } from "@beep/repo-cli/test/Cache"
 * import * as O from "effect/Option"
 * const request = CacheR2FleetRequest.make({
 *   roots: ["/home/me/projects"],
 *   apply: false,
 *   output: O.none(),
 *   workstation: "/repo/packages/tooling/infra/turbo-cache/r2-pilot/workstation.sh"
 * })
 * console.assert(request.apply === false)
 * ```
 *
 * @internal
 * @category schemas
 * @since 0.0.0
 */
export class CacheR2FleetRequest extends S.Opaque<CacheR2FleetRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    roots: S.Array(S.String),
    apply: S.Boolean,
    output: S.Option(S.String),
    workstation: S.String,
  }).pipe(
    $I.annoteSchema("CacheR2FleetRequest", {
      description: "Clone roots, apply flag, optional private receipt path and the enrollment script.",
    })
  )
) {}
