/**
 * Shared-kernel entity identifier value.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $SharedDomainId } from "@beep/identity";
import * as S from "effect/Schema";

const $I = $SharedDomainId.create("entity/EntityId");

/**
 * Storage-neutral positive integer used by every v1 persisted entity id.
 *
 * **Example** (Decode entity id value)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { EntityIdValue } from "@beep/shared-domain/entity/EntityId"
 * import * as S from "effect/Schema"
 *
 * const program = Effect.gen(function* () {
 *   const id = yield* S.decodeUnknownEffect(EntityIdValue)(1)
 *   return id
 * })
 * console.log(program)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const EntityIdValue = S.Int.check(
  S.isGreaterThan(0, { message: "Expected a positive integer" }),
  S.isBetween(
    {
      minimum: 1,
      maximum: 2_147_483_647,
    },
    {
      description: "A positive generated entity id in the v1 integer id range.",
      title: "Generated Entity Id Range",
    }
  )
).pipe(
  S.brand("EntityIdValue"),
  $I.annoteSchema("EntityIdValue", {
    description: "Storage-neutral positive integer used by shared-kernel persisted entity ids.",
  })
);

/**
 * **Example** (Type annotated entity id)
 *
 * ```ts
 * import { EntityIdValue } from "@beep/shared-domain/entity/EntityId"
 * import * as S from "effect/Schema"
 *
 * const id: EntityIdValue = S.decodeUnknownSync(EntityIdValue)(1)
 * console.log(id)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type EntityIdValue = typeof EntityIdValue.Type;
