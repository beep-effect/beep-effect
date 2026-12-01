/**
 * Sign-ins that outlive the program: one browser profile for each account
 * a user keeps on a platform.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as MutableHashMap from "effect/MutableHashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { Browser, BrowserFailed } from "./browser.ts";
import { Platform } from "./locator.ts";
import type * as Scope from "effect/Scope";
import type { Placement, Tab } from "./browser.ts";

const $I = $SocialMapperId.create("core/session");

/**
 * **Details**
 *
 * `name` tells apart several accounts on one platform. A user with one
 * account never names it and gets `default`.
 *
 * **Example** (Name a second account)
 *
 * ```ts import.meta.vitest name="Name a second account"
 * import { Session } from "@/core/session"
 *
 * Session.make({ platform: "onlyfans" }).name // => "default"
 * Session.make({ platform: "onlyfans", name: "work" }).name // => "work"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Session extends S.Opaque<
  Session,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    platform: Platform,
    name: S.String.check(S.isPattern(/^[a-z0-9][a-z0-9-]{0,31}$/)).pipe(
      S.annotateKey({ description: "Which of the user's accounts on the platform this is." }),
      S.withDecodingDefaultTypeKey(Effect.succeed("default")),
      S.withConstructorDefault(Effect.succeed("default"))
    ),
  }).pipe($I.annoteSchema("Session", { description: "One kept sign-in on one platform." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Session {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly name?: string;
    readonly platform: Platform.Encoded;
  }
}

const sharedTabs = 64;

const unreadable = ({ message }: { readonly message: string }) => BrowserFailed.make({ detail: message });

/**
 * Hands out browser windows that carry a kept sign-in.
 *
 * **Details**
 *
 * `signIn` opens a visible window at the address given and returns once the
 * user closes it; whatever they signed in to stays in the profile. `tab`
 * opens the same profile for a mapper, drawn where the layer's `mapping`
 * placement says. Tabs of one session share its window, each on a page of
 * its own, so a reader can open a post while a mapper holds the listing; a
 * sign-in waits until every tab has closed. While a sign-in window is open, `tab` and a second
 * `signIn` of that session fail at once: the user decides when a sign-in
 * ends, so nothing may wait on it. `directory` names the kept profile of a
 * session, for a program that reads its cookies without opening a window,
 * and is none before the first sign-in.
 *
 * **Example** (Sign in once, then map without a window)
 *
 * ```ts import.meta.vitest name="Sign in once, then map without a window"
 * import { Session, Sessions } from "@/core/session"
 * import * as Effect from "effect/Effect"
 *
 * const session = Session.make({ platform: "onlyfans" })
 * const program = Effect.gen(function* () {
 *   const sessions = yield* Sessions
 *   yield* sessions.signIn(session, new URL("https://onlyfans.com"))
 *   return yield* Effect.scoped(sessions.tab(session))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Sessions extends Context.Service<
  Sessions,
  {
    readonly list: Effect.Effect<ReadonlyArray<Session>, BrowserFailed>;
    readonly signIn: (session: Session, entry: URL) => Effect.Effect<void, BrowserFailed>;
    readonly tab: (session: Session) => Effect.Effect<Tab, BrowserFailed, Scope.Scope>;
    readonly forget: (session: Session) => Effect.Effect<void, BrowserFailed>;
    readonly directory: (session: Session) => Effect.Effect<O.Option<string>, BrowserFailed>;
  }
>()($I`Sessions`) {
  static readonly layer = (
    root: string,
    mapping: Placement = "headless"
  ): Layer.Layer<Sessions, never, Browser | FileSystem.FileSystem | Path.Path> =>
    Layer.effect(
      Sessions,
      Effect.gen(function* () {
        const browser = yield* Browser;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const locks = MutableHashMap.empty<string, Semaphore.Semaphore>();
        const signing = MutableHashSet.empty<string>();

        const key = ({ name, platform }: Session) => `${platform}/${name}`;

        const lock = (session: Session) =>
          O.getOrElse(MutableHashMap.get(locks, key(session)), () => {
            const made = Semaphore.makeUnsafe(sharedTabs);
            MutableHashMap.set(locks, key(session), made);
            return made;
          });

        const free = Effect.fn("Sessions.free")(function* (session: Session) {
          if (MutableHashSet.has(signing, key(session))) {
            return yield* BrowserFailed.make({
              detail: `the sign-in window for ${session.platform} is still open; close it first`,
            });
          }
        });

        const claimed = Effect.fn("Sessions.claimed")(function* (session: Session, permits: number) {
          const held = lock(session);
          yield* Effect.acquireRelease(Semaphore.take(held, permits), () => Semaphore.release(held, permits));
          const directory = path.join(root, session.platform, session.name);
          yield* Effect.mapError(fs.makeDirectory(directory, { recursive: true }), unreadable);
          return directory;
        });

        const open = Effect.fn("Sessions.open")(function* (session: Session, window: Placement) {
          const directory = yield* claimed(session, 1);
          return yield* browser.open({ directory, window });
        });

        const named = (platform: Platform) =>
          fs.readDirectory(path.join(root, platform)).pipe(
            Effect.map(
              A.map((name) =>
                Session.makeOption({
                  platform,
                  name,
                })
              )
            ),
            Effect.map(A.getSomes)
          );

        const list = fs.exists(root).pipe(
          Effect.flatMap((present) => (present ? fs.readDirectory(root) : Effect.succeed(A.empty<string>()))),
          Effect.map(A.filter(S.is(Platform))),
          Effect.flatMap(Effect.forEach(named, { concurrency: 1 })),
          Effect.mapBoth({ onSuccess: A.flatten, onFailure: unreadable }),
          Effect.withSpan("Sessions.list")
        );

        const signIn: {
          (session: Session, entry: URL): Effect.Effect<void, BrowserFailed>;
          (entry: URL): (session: Session) => Effect.Effect<void, BrowserFailed>;
        } = dual(
          2,
          Effect.fn("Sessions.signIn")(function* (
            session: Session,
            entry: URL
          ): Effect.fn.Return<void, BrowserFailed, Scope.Scope> {
            yield* free(session);
            yield* Effect.acquireRelease(
              Effect.sync(() => MutableHashSet.add(signing, key(session))),
              () => Effect.sync(() => MutableHashSet.remove(signing, key(session)))
            );
            const directory = yield* claimed(session, sharedTabs);
            yield* browser.signIn({ directory, entry });
          }, Effect.scoped)
        );

        const tab = Effect.fn("Sessions.tab")((session: Session) =>
          Effect.andThen(free(session), open(session, mapping))
        );

        const directory = Effect.fn("Sessions.directory")(function* (session: Session) {
          yield* free(session);
          const kept = path.join(root, session.platform, session.name);
          const present = yield* Effect.mapError(fs.exists(kept), unreadable);
          return present ? O.some(kept) : O.none();
        });

        const forget = Effect.fn("Sessions.forget")(function* (session: Session) {
          yield* fs
            .remove(path.join(root, session.platform, session.name), {
              recursive: true,
              force: true,
            })
            .pipe(Semaphore.withPermits(lock(session), sharedTabs));
        }, Effect.mapError(unreadable));

        return {
          list,
          signIn,
          tab,
          forget,
          directory,
        };
      })
    );
}
