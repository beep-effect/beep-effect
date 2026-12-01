/**
 * The surfaces of a linked account and their posts: what each listing's
 * crawl stands at, which one is open, and the runs that map and save it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Reactivity from "effect/reactivity/Reactivity";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import { Standing } from "@/core/standing";
import { booted, LabClient, library, runtime } from "./Client.ts";
import type * as Ids from "@beep/party-domain/Ids";
import type { MapMode } from "@/core/runs";
import type { Surface, SurfaceKey } from "@/core/surface";

const settled = (surfaces: ReadonlyArray<Surface>): boolean =>
  !A.some(surfaces, ({ standing }) => Standing.guards.mapping(standing));

/**
 * The surfaces the lab keeps for an account.
 *
 * **Details**
 *
 * While any of them is being mapped the list is read again every second, so
 * the page count and new posts move as the run goes, and the open posts are
 * read again with it; once none is, it rests until a run starts or ends.
 *
 * **Example** (Follow an account's surfaces)
 *
 * ```ts import.meta.vitest name="Follow an account's surfaces"
 * import { surfaces } from "@/client/Surface.atoms"
 * import * as Ids from "@beep/party-domain/Ids"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const read = (registry: AtomRegistry.AtomRegistry) => registry.get(surfaces(Ids.AccountId.make("party-acct:1")))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const surfaces = Atom.family((account: Ids.AccountId) =>
  runtime
    .atom((get) =>
      Stream.fromEffectSchedule(
        booted(LabClient.use((client) => client("AccountSurfaces", { account })))(get),
        Schedule.spaced(Duration.seconds(1))
      ).pipe(
        Stream.takeUntil(settled),
        Stream.tap(() => Reactivity.invalidate(["posts"]))
      )
    )
    .pipe(Atom.withReactivity(["surfaces", library]))
);

/**
 * The surface whose posts are open, if any.
 *
 * **Example** (Open no surface at first)
 *
 * ```ts import.meta.vitest name="Open no surface at first"
 * import { chosen } from "@/client/Surface.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 * import * as O from "effect/Option"
 *
 * O.isNone(AtomRegistry.make().get(chosen)) // => true
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const chosen = Atom.make(O.none<SurfaceKey>()).pipe(Atom.keepAlive);

/**
 * The posts the lab holds for a surface, in the order the surface lists
 * them.
 *
 * **Example** (Read a surface's posts)
 *
 * ```ts import.meta.vitest name="Read a surface's posts"
 * import { posts } from "@/client/Surface.atoms"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const key = SurfaceKey.make({ account: Ids.AccountId.make("party-acct:1"), listing: SurfaceListing.cases.vsco.make({}) })
 * const read = (registry: AtomRegistry.AtomRegistry) => registry.get(posts(key))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const posts = Atom.family((key: SurfaceKey) =>
  runtime
    .atom(
      booted(
        LabClient.use((client) => Stream.runCollect(client("SurfacePosts", { key }))).pipe(Effect.map(A.fromIterable))
      )
    )
    .pipe(Atom.withReactivity(["posts", library]))
);

/**
 * Starts a run over a surface, fresh, catching up or resuming.
 *
 * **Example** (Map a surface afresh)
 *
 * ```ts import.meta.vitest name="Map a surface afresh"
 * import { run } from "@/client/Surface.atoms"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const key = SurfaceKey.make({ account: Ids.AccountId.make("party-acct:1"), listing: SurfaceListing.cases.vsco.make({}) })
 * const map = (registry: AtomRegistry.AtomRegistry) => registry.set(run(key), "fresh")
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const run = Atom.family((key: SurfaceKey) =>
  runtime.fn<MapMode>()(
    Effect.fn("Surface.run")(function* (mode: MapMode) {
      return yield* LabClient.use((client) => client("SurfaceMapRun", { key, mode }));
    }),
    { reactivityKeys: ["surfaces", "posts"] }
  )
);

/**
 * Stops the run over a surface; what it read so far stays.
 *
 * **Example** (Stop a run)
 *
 * ```ts import.meta.vitest name="Stop a run"
 * import { stop } from "@/client/Surface.atoms"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const key = SurfaceKey.make({ account: Ids.AccountId.make("party-acct:1"), listing: SurfaceListing.cases.vsco.make({}) })
 * const halt = (registry: AtomRegistry.AtomRegistry) => registry.set(stop(key), undefined)
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const stop = Atom.family((key: SurfaceKey) =>
  runtime.fn<void>()(
    Effect.fn("Surface.stop")(function* () {
      return yield* LabClient.use((client) => client("SurfaceMapStop", { key }));
    }),
    { reactivityKeys: ["surfaces", "posts"] }
  )
);

/**
 * Saves the files of a surface's slots that are not saved yet.
 *
 * **Example** (Save a surface's files)
 *
 * ```ts import.meta.vitest name="Save a surface's files"
 * import { download } from "@/client/Surface.atoms"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const key = SurfaceKey.make({ account: Ids.AccountId.make("party-acct:1"), listing: SurfaceListing.cases.vsco.make({}) })
 * const save = (registry: AtomRegistry.AtomRegistry) => registry.set(download(key), undefined)
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const download = Atom.family((key: SurfaceKey) =>
  runtime.fn<void>()(
    Effect.fn("Surface.download")(function* () {
      return yield* LabClient.use((client) => client("SurfaceDownload", { key }));
    }),
    { reactivityKeys: ["posts"] }
  )
);
