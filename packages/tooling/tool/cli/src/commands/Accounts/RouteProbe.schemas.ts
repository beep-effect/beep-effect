/**
 * What a route liveness probe takes and returns: the T3 thread it asks about
 * and the liveness it read.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";
import { PrProvenanceHarness } from "../Yeet/internal/Provenance.ts";

const $I = $RepoCliId.create("commands/Session/Route.schemas");

/**
 * How reachable a route is at the moment it is read. Never stored.
 *
 * **Details**
 *
 * `live` takes a message now; `dormant` is a T3 thread that a send wakes;
 * `unreachable` is an environment that does not answer; `dead` is a session
 * that no longer exists; `unknown` means the evidence could not be read and is
 * never treated as `dead`.
 *
 * **Example** (Narrow a liveness)
 *
 * ```ts
 * import { RouteLiveness } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(RouteLiveness.is.unknown("unknown")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RouteLiveness = LiteralKit(["live", "dormant", "unreachable", "dead", "unknown"]).pipe(
  $I.annoteSchema("RouteLiveness", { description: "How reachable a session route is when it is read." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type RouteLiveness = typeof RouteLiveness.Type;

/**
 * A T3 thread on one environment: durable, and the only route that crosses
 * hosts. A send to an idle thread starts it.
 *
 * **Gotchas**
 *
 * Thread ids are opaque and can exceed 300 characters. Store and print them
 * verbatim; never parse or shorten them.
 *
 * **Example** (Make a thread route)
 *
 * ```ts
 * import { T3ThreadRoute } from "@beep/repo-cli/test/Accounts"
 *
 * const route = T3ThreadRoute.make({ environmentId: "env-1", threadId: "mcp:launch:abc", provider: "claude-code" })
 * console.log(route._tag) // "t3-thread"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class T3ThreadRoute extends S.Opaque<T3ThreadRoute, { readonly brand: unique symbol }>()(
  S.TaggedStruct("t3-thread", {
    environmentId: S.NonEmptyString,
    threadId: S.NonEmptyString,
    provider: PrProvenanceHarness,
  }).pipe($I.annoteSchema("T3ThreadRoute", { description: "A T3 thread address: environment id plus thread id." }))
) {}

/**
 * What a probe read about one route, before the send call is rendered.
 *
 * **Example** (Make an unknown reading)
 *
 * ```ts
 * import { RouteProbeReading } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const reading = RouteProbeReading.make({ liveness: "unknown", detail: "index unreadable", currentName: O.none(), parentThreadId: O.none() })
 * console.log(reading.liveness) // "unknown"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RouteProbeReading extends S.Opaque<RouteProbeReading, { readonly brand: unique symbol }>()(
  S.Struct({
    liveness: RouteLiveness,
    detail: S.String,
    currentName: S.OptionFromNullOr(S.String),
    parentThreadId: S.OptionFromNullOr(S.String),
  }).pipe(
    $I.annoteSchema("RouteProbeReading", {
      description: "A route's computed liveness, the evidence for it, and the names it found.",
    })
  )
) {}
