/**
 * The layer that serves the reader contract, kept apart from the contract so
 * that a client importing the protocol never loads a handler.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { LibraryRpcs, PartyRpcs, ReaderRpcs } from "./protocol.ts";
import * as Operation from "./rpcs/Operation.ts";
import {
  AccountResolve,
  AccountSurfaces,
  Connections,
  DepictionClear,
  DepictionJudge,
  Download,
  InventoryList,
  Items,
  LinkConfirm,
  LinkDeclare,
  LinkDismiss,
  LinkRemove,
  MapRun,
  MapStop,
  MapWatch,
  NearGroups,
  PartyAccounts,
  PartyCreate,
  PartyGet,
  PartyList,
  PartyRelabel,
  PlatformList,
  Posts,
  Profile,
  ReferenceAdd,
  ReferenceCanonical,
  ReferenceRemove,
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
 * Serves {@link ReaderRpcs} from whatever readers and mappers are provided.
 *
 * **Details**
 *
 * Each handler is the dispatcher of the same name, which picks the reader or
 * mapper of the locator's platform, so the layer needs all fourteen readers and
 * all fourteen mappers, and existing implementations serve the protocol
 * unchanged.
 *
 * **Example** (Count the operations the layer serves)
 *
 * ```ts import.meta.vitest name="Count the operations the layer serves"
 * import { ReaderRpcs } from "@/core/protocol"
 * import { ReaderHandlers } from "@/core/protocol.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(ReaderHandlers) // => true
 * ReaderRpcs.requests.size // => 4
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const ReaderHandlers = ReaderRpcs.toLayer(Operation.handlers({ Items, Posts, Profile, Connections }));

/**
 * Serves {@link LibraryRpcs} from the library, the kept sessions and the
 * download service.
 *
 * **Example** (Serve the library in process)
 *
 * ```ts import.meta.vitest name="Serve the library in process"
 * import { LibraryRpcs } from "@/core/protocol"
 * import { LibraryHandlers } from "@/core/protocol.layer"
 * import * as Effect from "effect/Effect"
 * import * as RpcTest from "effect/rpc/RpcTest"
 *
 * const records = Effect.gen(function* () {
 *   const client = yield* RpcTest.makeClient(LibraryRpcs)
 *   return yield* client.InventoryList({})
 * }).pipe(Effect.provide(LibraryHandlers))
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const LibraryHandlers = LibraryRpcs.toLayer(
  Operation.handlers({ MapRun, MapWatch, MapStop, InventoryList, SessionList, SessionOpen, Download, PlatformList })
);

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
    PartyAccounts,
    AccountSurfaces,
    SurfacePosts,
    SurfaceMapRun,
    SurfaceMapWatch,
    SurfaceMapStop,
    SurfaceDownload,
    DepictionJudge,
    DepictionClear,
    ReviewQueue,
    NearGroups,
  })
);
