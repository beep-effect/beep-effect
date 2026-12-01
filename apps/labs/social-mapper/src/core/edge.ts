/**
 * Relations between accounts, read from what the lab has seen of them.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as S from "effect/Schema";

const $I = $SocialMapperId.create("core/edge");

/**
 * **Details**
 *
 * `follows` is stored once a site's follower list is read. The other three
 * are derived from stored posts: the author `tagged` each account tagged on a
 * slot, `mentioned` each account named in the caption, and `collaborated`
 * with each co-author.
 *
 * **Example** (Tell a stored relation from a derived one)
 *
 * ```ts import.meta.vitest name="Tell a stored relation from a derived one"
 * import { Relation } from "@/core/edge"
 *
 * Relation.is.follows("follows") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Relation = LiteralKit(["follows", "tagged", "mentioned", "collaborated"]).pipe(
  $I.annoteSchema("Relation", { description: "How one account points at another." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Relation = typeof Relation.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Relation {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = "follows" | "tagged" | "mentioned" | "collaborated";
}

/**
 * **Details**
 *
 * An edge is a read model, never a table of its own for the derived
 * relations. A relation between two parties is read through the links of
 * their accounts.
 *
 * **Example** (Record that one account tagged another)
 *
 * ```ts import.meta.vitest name="Record that one account tagged another"
 * import { AccountEdge } from "@/core/edge"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as DateTime from "effect/DateTime"
 *
 * const edge = AccountEdge.make({
 *   from: Ids.AccountId.make("party-acct:author"),
 *   to: Ids.AccountId.make("party-acct:friend"),
 *   relation: "tagged",
 *   observedAt: DateTime.makeUnsafe(0),
 * })
 * edge.relation // => "tagged"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountEdge extends S.Opaque<AccountEdge, { readonly brand: unique symbol }>()(
  S.Struct({
    from: Ids.AccountId.pipe(S.annotateKey({ description: "Account the relation starts from." })),
    to: Ids.AccountId.pipe(S.annotateKey({ description: "Account the relation points at." })),
    relation: Relation,
    observedAt: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the relation was last seen." })),
  }).pipe($I.annoteSchema("AccountEdge", { description: "One relation from one account to another." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountEdge {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly from: string;
    readonly observedAt: number;
    readonly relation: Relation.Encoded;
    readonly to: string;
  }
}
