/**
 * Predicate helpers and re-exports for structural runtime checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { dual } from "effect/Function";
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

/**
 * Returns a predicate that succeeds when an unknown value is an object with all
 * the requested own or inherited properties.
 *
 * **Details**
 *
 * Supports both data-last and data-first invocation styles.
 *
 * **Example** (Data-last and data-first)
 *
 * ```ts
 * import { hasProperties } from "@beep/utils/Predicate"
 *
 * // Data-last style
 * const hasFooBar = hasProperties("foo", "bar")
 * const result1 = hasFooBar({ foo: 1, bar: 2 })
 * // true
 *
 * // Data-first style
 * const required: readonly ["foo", "bar"] = ["foo", "bar"]
 * const result2 = hasProperties({ foo: 1, bar: 2 }, required)
 * // true
 *
 * console.log(result1)
 * console.log(result2)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const hasProperties: {
  <Properties extends A.NonEmptyReadonlyArray<PropertyKey>>(
    ...properties: Properties
  ): (self: unknown) => self is { [K in Properties[number]]: unknown };
  <Properties extends A.NonEmptyReadonlyArray<PropertyKey>>(
    properties: Properties
  ): (self: unknown) => self is { [K in Properties[number]]: unknown };
  <Properties extends A.NonEmptyReadonlyArray<PropertyKey>>(
    self: unknown,
    properties: Properties
  ): self is { [K in Properties[number]]: unknown };
} = dual(
  (args) => args.length === 2 && A.isArray(args[1]),
  <Properties extends A.NonEmptyReadonlyArray<PropertyKey>>(
    self: unknown,
    firstPropertyOrProperties: PropertyKey | Properties,
    ...remainingProperties: ReadonlyArray<PropertyKey>
  ): self is { [K in Properties[number]]: unknown } => {
    const properties = (A.isArray(firstPropertyOrProperties)
      ? firstPropertyOrProperties
      : [firstPropertyOrProperties, ...remainingProperties]) as unknown as Properties;

    return P.isObject(self) && A.every(properties, (property) => P.hasProperty(self, property));
  }
);
