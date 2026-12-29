/**
 * Schemas for Next.js subresource integrity plugin configuration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $OipWebId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";

const $I = $OipWebId.create("next/models/SubresourceIntegrityPlugin.schema");

/**
 * Supported subresource integrity hash algorithms.
 *
 * **Example** (Inspect algorithm schema)
 *
 * ```ts
 * import { SubresourceIntegrityAlgorithm } from "@/next/models/SubresourceIntegrityPlugin.schema"
 * const algorithm = SubresourceIntegrityAlgorithm
 * console.log(algorithm)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const SubresourceIntegrityAlgorithm = LiteralKit(["sha256", "sha384", "sha512"]).pipe(
  $I.annoteSchema("SubresourceIntegrityAlgorithm", {
    description: "Subresource Integrity algorithm",
  })
);

type SubresourceIntegrityAlgorithm = typeof SubresourceIntegrityAlgorithm.Type;
