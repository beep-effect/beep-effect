/**
 * The failure every store of the party model shares: its database could not
 * be read or written.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $SocialMapperId.create("core/storage");

/**
 * **Details**
 *
 * `detail` is for a log, never for branching. A failure that a caller can act
 * on, such as a missing party or an unknown account, has its own error.
 *
 * **Example** (Recover from a database that cannot be written)
 *
 * ```ts import.meta.vitest name="Recover from a database that cannot be written"
 * import { StorageFailed } from "@/core/storage"
 * import * as Effect from "effect/Effect"
 *
 * const outcome = Effect.fail(StorageFailed.make({ detail: "database is locked" })).pipe(
 *   Effect.catchTag("StorageFailed", ({ detail }) => Effect.succeed(detail))
 * )
 * Effect.runSync(outcome) // => "database is locked"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class StorageFailed extends S.TaggedError<StorageFailed, { readonly brand: unique symbol }>($I`StorageFailed`)(
  "StorageFailed",
  { detail: S.String },
  $I.annoteError<StorageFailed>("StorageFailed", {
    description: "The database behind the party model could not be read from or written to.",
  })
) {
  static readonly of = ({ message }: { readonly message: string }): StorageFailed =>
    StorageFailed.make({ detail: message });
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace StorageFailed {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "StorageFailed";
    readonly detail: string;
  }
}
