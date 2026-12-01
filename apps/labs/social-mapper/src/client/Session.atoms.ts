/**
 * The browser sessions the lab maps through: the platforms it has mappers
 * for and the sign-in window of each.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import { booted, LabClient, library, runtime } from "./Client.ts";
import type { Platform } from "@/core/locator";

/**
 * Every platform the lab has a mapper for, with the page its sign-in opens
 * on.
 *
 * **Details**
 *
 * It waits out a library server that does not answer yet.
 *
 * **Example** (Read the platforms)
 *
 * ```ts import.meta.vitest name="Read the platforms"
 * import { platforms } from "@/client/Session.atoms"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const read = (registry: AtomRegistry.AtomRegistry) => registry.get(platforms)
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const platforms = runtime
  .atom(booted(LabClient.use((client) => client("PlatformList", {}))))
  .pipe(Atom.withReactivity([library]));

/**
 * Opens a platform's sign-in window and keeps it open until the operator
 * finishes, which interrupts it and keeps the session.
 *
 * **Example** (Open Instagram's sign-in)
 *
 * ```ts import.meta.vitest name="Open Instagram's sign-in"
 * import { signIn } from "@/client/Session.atoms"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const open = (registry: AtomRegistry.AtomRegistry) =>
 *   registry.set(signIn("instagram"), new URL("https://www.instagram.com/accounts/login/"))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const signIn = Atom.family((platform: Platform) =>
  runtime.fn<URL>()(
    Effect.fn("Session.signIn")(function* (entry: URL) {
      return yield* LabClient.use((client) => client("SessionOpen", { session: { platform }, entry }));
    })
  )
);
