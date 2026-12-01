/**
 * The window's contract declared as data: each operation names the schemas
 * of what it takes, what it yields and how it fails.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as RpcGroup from "effect/rpc/RpcGroup";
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
  ReviewQueue,
  SessionList,
  SessionOpen,
  SurfaceDownload,
  SurfaceMapRun,
  SurfaceMapStop,
  SurfaceMapWatch,
  SurfacePosts,
} from "./rpcs/index.ts";
import * as Operation from "./rpcs/Operation.ts";

/**
 * The sign-ins the lab keeps and the platforms it can map.
 *
 * **Details**
 *
 * `SessionOpen` answers once the sign-in window closes, so a client that
 * wants to end the sign-in early interrupts the call.
 *
 * **Example** (Find the operation that opens a sign-in)
 *
 * ```ts import.meta.vitest name="Find the operation that opens a sign-in"
 * import { SessionRpcs } from "@/core/protocol"
 * import * as O from "effect/Option"
 *
 * O.isSome(O.fromNullishOr(SessionRpcs.requests.get("SessionOpen"))) // => true
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const SessionRpcs = RpcGroup.make(...Operation.contracts({ SessionList, SessionOpen, PlatformList }));
/**
 * What a user does with the parties they keep: add them and their reference
 * images, link their accounts, map and save their surfaces, read what was
 * mapped, and judge the pictures.
 *
 * **Details**
 *
 * These operations act on the party model kept in the library database.
 * Pictures travel as base64 on the wire. `SurfacePosts`, `SurfaceMapWatch`
 * and `ReviewQueue` are streams, so their failures travel in the stream and
 * keep their tags. `SurfaceMapRun` answers at once and the run goes on.
 *
 * **Example** (Find the operation that streams the review)
 *
 * ```ts import.meta.vitest name="Find the operation that streams the review"
 * import { PartyRpcs } from "@/core/protocol"
 * import * as O from "effect/Option"
 * import * as RpcSchema from "effect/rpc/RpcSchema"
 *
 * const review = O.fromNullishOr(PartyRpcs.requests.get("ReviewQueue"))
 * O.map(review, ({ successSchema }) => RpcSchema.isStreamSchema(successSchema)) // => O.some(true)
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const PartyRpcs = RpcGroup.make(
  ...Operation.contracts({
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
    NearGroups,
  })
);
/**
 * Everything the window calls: the party model and the kept sign-ins, served
 * at one address.
 *
 * **Example** (Reach both groups through one contract)
 *
 * ```ts import.meta.vitest name="Reach both groups through one contract"
 * import { LabRpcs } from "@/core/protocol"
 *
 * LabRpcs.requests.has("PartyCreate") && LabRpcs.requests.has("SessionOpen") // => true
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const LabRpcs = PartyRpcs.merge(SessionRpcs);
