/**
 * The one `throw` statement of the foundation kit (`@beep/types`, `@beep/identity`, `@beep/schema`, `@beep/utils`).
 *
 * **Details**
 *
 * A builder misused while a module is being defined has no caller to hand a failure to: `LiteralKit.pick` of no
 * literal, an identity template with the wrong number of segments, a static defined twice, an IRI minted again. Each
 * such misuse fires once, when the module loads, never on data. Where a type can refuse the misuse, the type does;
 * what a type cannot see calls {@link defect} with the misuse's tagged error, so the module fails to load with a
 * failure that names it. The one other caller is a case the types prove cannot happen, such as a total `match` given
 * a value outside its literals.
 *
 * Nothing that depends on input or on the runtime comes here: such a failure is a typed `Result`, `Option` or `Effect`
 * failure (Benjamin, 2026-11-29; `standards/architecture/DECISIONS.md`, "The Foundation Kit Packages Write No Throw").
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Fails the module being defined with `error`, the tagged error of a misuse no type could refuse.
 *
 * **Example** (A builder refusing a misuse no type sees)
 *
 * ```ts
 * import { defect } from "@beep/identity/Defect"
 * import * as A from "effect/Array"
 * import * as S from "effect/Schema"
 *
 * class EmptyChoiceError extends S.TaggedError<EmptyChoiceError, { readonly brand: unique symbol }>()("EmptyChoiceError", {}) {}
 *
 * const choose = <A>(choices: ReadonlyArray<A>): ReadonlyArray<A> =>
 *   A.isReadonlyArrayEmpty(choices) ? defect(EmptyChoiceError.make({})) : choices
 *
 * console.log(choose(["a"]))
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const defect = <E extends Error & { readonly _tag: string }>(error: E): never => {
  throw error;
};
