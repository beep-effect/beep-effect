/**
 * UserId schema and runtime type.
 *
 * @packageDocumentation
 * @category entity-ids
 * @since 0.0.0
 */

import { $SharedDomainId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import { EntityIdValue } from "../../entity/EntityId.ts";

const $I = $SharedDomainId.create("identity/Shared");

/**
 * User entity identifier.
 *
 * **Example** (Make a user id)
 *
 * ```ts
 * import { UserId } from "@beep/shared-domain/identity/Shared"
 *
 * console.log(UserId.make(1))
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export const UserId = EntityIdValue.pipe(
  S.brand("SharedUserId"),
  $I.annoteSchema("SharedUserId", {
    description: "Identifier for a shared-kernel user entity.",
  })
);

/**
 * Companion type for {@link UserId.Type}.
 *
 * **Example** (Decode UserId with Schema)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { UserId } from "@beep/shared-domain/identity/Shared"
 * import * as S from "effect/Schema"
 *
 * const program = Effect.gen(function* () {
 *   const id = yield* S.decodeUnknownEffect(UserId)(1)
 *   return id
 * })
 * console.log(program)
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export type UserId = typeof UserId.Type;
