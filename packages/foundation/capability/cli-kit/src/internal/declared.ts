/**
 * Declared schemas for the values an option record carries that no data schema describes: a number that may be
 * non-finite, a path-display callback and the links service.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as P from "effect/Predicate"
import * as S from "effect/Schema"

import type { CliLinksShape } from "../CliLinks.ts"
import { $CliKitId } from "./CliKitId.ts"

const $I = $CliKitId.create("internal/declared")

/**
 * Any JavaScript number, the non-finite ones included: a width of `Infinity` means unbounded, and the renderers
 * normalize `NaN` themselves.
 *
 * **Example** (Accept an unbounded width)
 *
 * ```ts import.meta.vitest name="Accept an unbounded width"
 * import { AnyNumber } from "./declared.ts"
 * import * as S from "effect/Schema"
 *
 * S.is(AnyNumber)(Number.POSITIVE_INFINITY) // => true
 * ```
 *
 * @category schemas
 */
export const AnyNumber = S.declare<number>(P.isNumber).pipe(
  $I.annoteSchema("AnyNumber", { description: "Any JavaScript number, the non-finite ones included." })
)

/**
 * A callback that turns an absolute path into its display form, for example relative to the workspace.
 *
 * **Example** (Accept a path display callback)
 *
 * ```ts import.meta.vitest name="Accept a path display callback"
 * import { DisplayPath } from "./declared.ts"
 * import * as S from "effect/Schema"
 *
 * S.is(DisplayPath)((absolute: string) => absolute) // => true
 * ```
 *
 * @category schemas
 */
export const DisplayPath = S.declare<(absolute: string) => string>((value): value is (absolute: string) => string =>
  P.isFunction(value)
).pipe($I.annoteSchema("DisplayPath", { description: "A callback turning an absolute path into its display form." }))

/**
 * **Example** (Reject a record without a target function)
 *
 * ```ts import.meta.vitest name="Reject a record without a target function"
 * import { LinksService } from "./declared.ts"
 * import * as S from "effect/Schema"
 *
 * S.is(LinksService)({ mode: "off" }) // => false
 * ```
 *
 * @category schemas
 */
export const LinksService = S.declare<CliLinksShape>(
  (value): value is CliLinksShape =>
    P.hasProperty(value, "mode") && P.hasProperty(value, "target") && P.isFunction(value.target)
).pipe($I.annoteSchema("LinksService", { description: "The links service value: a mode and a target function." }))
