/**
 * Predicate helpers and re-exports for structural runtime checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as P from "effect/Predicate";
import * as Result from "effect/Result";

/**
 * **Example** (Import Predicate helpers)
 *
 * ```ts
 * import * as P from "@beep/utils/Predicate"
 *
 * const isObject = P.isObject({ ok: true })
 * console.log(isObject)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "effect/Predicate";

/**
 * Returns whether an unknown value can be inspected with reflection without
 * triggering a throwing Proxy trap.
 *
 * **Example** (Proxy trap safety check)
 *
 * ```ts
 * import * as P from "@beep/utils/Predicate"
 *
 * // A revoked proxy fails every trap with a TypeError.
 * const { proxy, revoke } = Proxy.revocable({}, {})
 * revoke()
 * console.log(P.hasInspectableObjectShape(proxy)) // false
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const hasInspectableObjectShape = (value: unknown): boolean => {
  if (!P.isObject(value)) {
    return true;
  }

  return Result.getOrElse(
    Result.try(() => {
      Reflect.getPrototypeOf(value);
      for (const key of Reflect.ownKeys(value)) {
        Reflect.getOwnPropertyDescriptor(value, key);
      }
      return true;
    }),
    () => false
  );
};
