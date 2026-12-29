/**
 * Shared `gh` (GitHub CLI) response schemas for the repo CLI.
 *
 * These are the cross-command shapes decoded from `gh` JSON and GraphQL output.
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("internal/github/GhSchema");

/**
 * **Details**
 *
 * `__typename` is present only when the GraphQL selection asked for it. It is
 * what separates a review bot (`"Bot"`) from a person on a review thread's
 * newest comment, and it is optional rather than a separate class so the many
 * queries that never select it keep decoding unchanged.
 *
 * `type` is the REST API's account type (`"User"`, `"Bot"`, `"Organization"`)
 * on a REST payload's `user`. A GitHub App can post under a login without the
 * `[bot]` suffix (Copilot's reviewer posts as `Copilot`), and `type: "Bot"` is
 * then the only field that says it is not a person. It is optional for the
 * same reason as `__typename`: GraphQL actors never carry it.
 *
 * **Example** (Make actor from login)
 *
 * ```ts
 * import { GhActor } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(GhActor.make({ login: "octocat" }).login)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GhActor extends S.Opaque<GhActor, { readonly brand: unique symbol }>()(
  S.Struct({
    __typename: S.optionalKey(S.String),
    login: S.String,
    type: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("GhActor", {
      description:
        "GitHub actor metadata returned by gh, optionally carrying the GraphQL actor typename or the REST account type.",
    })
  )
) {}

/**
 * **Example** (Make page info fields)
 *
 * ```ts
 * import { GhPageInfo } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(GhPageInfo.make({ endCursor: null, hasNextPage: false }).hasNextPage)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GhPageInfo extends S.Opaque<GhPageInfo, { readonly brand: unique symbol }>()(
  S.Struct({
    endCursor: S.NullOr(S.String),
    hasNextPage: S.Boolean,
  }).pipe(
    $I.annoteSchema("GhPageInfo", {
      description: "GitHub GraphQL connection pagination metadata.",
    })
  )
) {}
