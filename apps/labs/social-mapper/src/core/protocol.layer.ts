/**
 * The layers that serve the window's contract, kept apart from the contract
 * so that a client importing the protocol never loads a handler.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { PartyRpcs, SessionRpcs } from "./protocol.ts";
import * as Operation from "./rpcs/Operation.ts";
import {
  AccountResolve,
  AccountSurfaces,
  DepictionClear,
  DepictionJudge,
  LinkConfirm,
  LinkDeclare,
  LinkDismiss,
  LinkDisplaced,
  LinkRemove,
  NearGroups,
  PartyAccounts,
  PartyCreate,
  PartyGet,
  PartyLinks,
  PartyList,
  PartyRelabel,
  PlatformList,
  ReferenceAdd,
  ReferenceCanonical,
  ReferenceRemove,
  ReviewCounts,
  ReviewQueue,
  SessionList,
  SessionOpen,
  SurfaceDownload,
  SurfaceMapRun,
  SurfaceMapStop,
  SurfaceMapWatch,
  SurfacePosts,
} from "./rpcs/server.ts";

/**
 * Serves {@link SessionRpcs} from the kept sessions and the catalog of
 * installed platforms.
 *
 * **Example** (Serve the sign-ins in process)
 *
 * ```ts import.meta.vitest name="Serve the sign-ins in process"
 * import { SessionRpcs } from "@/core/protocol"
 * import { SessionHandlers } from "@/core/protocol.layer"
 * import * as Effect from "effect/Effect"
 * import * as RpcTest from "effect/rpc/RpcTest"
 *
 * const kept = Effect.gen(function* () {
 *   const client = yield* RpcTest.makeClient(SessionRpcs)
 *   return yield* client.SessionList({})
 * }).pipe(Effect.provide(SessionHandlers))
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const SessionHandlers = SessionRpcs.toLayer(Operation.handlers({ SessionList, SessionOpen, PlatformList }));

/**
 * Serves {@link PartyRpcs} from the party model: the parties, accounts,
 * links, posts, assets and depictions the library database keeps, and the
 * surface runs and slot downloads that fill it.
 *
 * **Example** (Serve the parties in process)
 *
 * ```ts import.meta.vitest name="Serve the parties in process"
 * import { PartyRpcs } from "@/core/protocol"
 * import { PartyHandlers } from "@/core/protocol.layer"
 * import * as Effect from "effect/Effect"
 * import * as RpcTest from "effect/rpc/RpcTest"
 *
 * const parties = Effect.gen(function* () {
 *   const client = yield* RpcTest.makeClient(PartyRpcs)
 *   return yield* client.PartyList({})
 * }).pipe(Effect.provide(PartyHandlers))
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const PartyHandlers = PartyRpcs.toLayer(
  Operation.handlers({
    PartyCreate,
    PartyList,
    PartyGet,
    PartyRelabel,
    ReferenceAdd,
    ReferenceCanonical,
    ReferenceRemove,
    AccountResolve,
    LinkDeclare,
    LinkConfirm,
    LinkDismiss,
    LinkRemove,
    LinkDisplaced,
    PartyAccounts,
    PartyLinks,
    AccountSurfaces,
    SurfacePosts,
    SurfaceMapRun,
    SurfaceMapWatch,
    SurfaceMapStop,
    SurfaceDownload,
    DepictionJudge,
    DepictionClear,
    ReviewQueue,
    ReviewCounts,
    NearGroups,
  })
);
