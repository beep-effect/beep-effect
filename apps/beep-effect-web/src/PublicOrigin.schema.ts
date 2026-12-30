/**
 * The single public origin that hosts ring-0 projections of the repository.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { $BeepEffectWebId } from "./internal/BeepEffectWebId.ts"

const $I = $BeepEffectWebId.create("PublicOrigin")

/**
 * Schema for the apex origin `https://beep-effect.com`.
 *
 * **Details**
 *
 * The apex hosts public projections only. Services and authenticated instances
 * live on subdomains and are not modeled here. Read the origin from this schema
 * instead of writing it as a string literal.
 *
 * **Example** (Read the public origin)
 *
 * ```ts import.meta.vitest name="Read the public origin"
 * import { PublicOrigin } from "@/PublicOrigin.schema"
 *
 * PublicOrigin.literal // => "https://beep-effect.com"
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PublicOrigin = S.Literal("https://beep-effect.com").pipe(
  $I.annoteSchema("PublicOrigin", {
    description: "The apex origin that hosts public, unauthenticated projections of the beep-effect substrate."
  })
)

/**
 * @category models
 * @since 0.0.0
 */
export type PublicOrigin = typeof PublicOrigin.Type
