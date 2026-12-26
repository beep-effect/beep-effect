/**
 * Cap assertions and `effect/Number` re-exports.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { defect } from "@beep/identity/Defect";
import { dual } from "effect/Function";

/**
 * **Example** (Import Number helpers)
 *
 * ```ts
 * import * as Num from "@beep/utils/Number"
 *
 * console.log(Num)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "effect/Number";

/**
 * A dual assertion that validates a named, programmer-supplied cap.
 *
 * **Example** (Type a cap assertion)
 *
 * ```ts
 * import type { CapAssertion } from "@beep/utils/Number"
 * import { makeCapAssertion } from "@beep/utils/Number"
 *
 * import * as S from "effect/Schema"
 *
 * class CapError extends S.TaggedError<CapError, { readonly brand: unique symbol }>()("CapError", { message: S.String }) {}
 *
 * const assertCap: CapAssertion = makeCapAssertion("@beep/example", (message) => CapError.make({ message }))
 *
 * console.log(assertCap("maxDepth", 256)) // 256
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type CapAssertion = {
  (name: string, value: number): number;
  (value: number): (name: string) => number;
};

/**
 * Builds the internal-cap assertion shared by bounded parsers and matchers.
 *
 * **Details**
 *
 * The returned assertion passes a positive safe integer through unchanged.
 * Any other value fails, through `defect` of `@beep/identity/Defect`, with the
 * tagged error built by `onInvalid`, whose message reads
 * `<owner> internal cap <name> must be a positive integer, received <value>`.
 *
 * **Gotchas**
 *
 * Internal caps come from code, so a NaN, fractional or non-positive cap is a
 * wiring bug: a defect, never coerced or clamped.
 *
 * **Example** (Validate a cap in both call forms)
 *
 * ```ts
 * import { makeCapAssertion } from "@beep/utils/Number"
 * import * as S from "effect/Schema"
 *
 * class CapError extends S.TaggedError<CapError, { readonly brand: unique symbol }>()("CapError", { message: S.String }) {}
 *
 * const assertCap = makeCapAssertion("@beep/example", (message) => CapError.make({ message }))
 *
 * console.log(assertCap("maxDepth", 256)) // 256
 * console.log(assertCap(64)("maxDepth")) // 64
 * ```
 *
 * @param owner - Package name rendered at the start of the failure message.
 * @param onInvalid - Builds the tagged error the defect carries, from the rendered message.
 * @returns A dual assertion over `(name, value)`.
 * @category validation
 * @since 0.0.0
 */
export const makeCapAssertion: {
  (onInvalid: (message: string) => CapError): (owner: string) => CapAssertion;
  (owner: string, onInvalid: (message: string) => CapError): CapAssertion;
} = dual(
  2,
  (owner: string, onInvalid: (message: string) => CapError): CapAssertion =>
    dual(2, (name: string, value: number): number =>
      Number.isSafeInteger(value) && value >= 1
        ? value
        : defect(onInvalid(`${owner} internal cap ${name} must be a positive integer, received ${value}`))
    )
);

/**
 * The tagged error a {@link makeCapAssertion} failure carries.
 *
 * @category type-level
 * @since 0.0.0
 */
export type CapError = Error & { readonly _tag: string };
