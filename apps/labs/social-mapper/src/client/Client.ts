/**
 * The window's connection to the library server: one RPC client over the
 * whole contract, the atom runtime every other atom of the window runs on,
 * and the patience of the reads the window opens with.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Reactivity from "effect/reactivity/Reactivity";
import * as RpcClient from "effect/rpc/RpcClient";
import { RpcClientError } from "effect/rpc/RpcClientError";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import { LabRpcs } from "@/core/protocol";
import type * as RpcGroup from "effect/rpc/RpcGroup";

const $I = $SocialMapperId.create("client/Client");

/**
 * The flat client of {@link LabRpcs}: one function that takes an operation's
 * tag and payload.
 *
 * **Details**
 *
 * `http` reaches the server at `/rpc` of the page's own origin, where the
 * development server forwards it with the bearer token. A test provides a
 * client built in memory instead, through {@link transport}.
 *
 * **Example** (List the parties)
 *
 * ```ts import.meta.vitest name="List the parties through the lab client"
 * import { LabClient } from "@/client/Client"
 *
 * const parties = LabClient.use((client) => client("PartyList", {}))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class LabClient extends Context.Service<
  LabClient,
  RpcClient.RpcClient.Flat<RpcGroup.Rpcs<typeof LabRpcs>, RpcClientError>
>()($I`LabClient`) {
  static readonly http: Layer.Layer<LabClient> = Layer.effect(
    LabClient,
    RpcClient.make(LabRpcs, { flatten: true })
  ).pipe(
    Layer.provide(RpcClient.layerProtocolHttp({ url: "/rpc" })),
    Layer.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer])
  );
}

/**
 * The layer the window's client comes from.
 *
 * **Details**
 *
 * It holds {@link LabClient.http} unless a registry starts it with another
 * layer, which is how a test stands a server in for the real one.
 *
 * **Example** (Start a registry on another client)
 *
 * ```ts import.meta.vitest name="Start a registry on another client"
 * import { LabClient, transport } from "@/client/Client"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const registry = AtomRegistry.make({ initialValues: [[transport, LabClient.http]] })
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const transport = Atom.make(LabClient.http).pipe(Atom.keepAlive);

/**
 * The runtime every server atom of the window runs on, built from
 * {@link transport}.
 *
 * **Example** (Read the parties through the runtime)
 *
 * ```ts import.meta.vitest name="Read the parties through the runtime"
 * import { LabClient, runtime } from "@/client/Client"
 *
 * const parties = runtime.atom(LabClient.use((client) => client("PartyList", {})))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const runtime = Atom.runtime((get) => get(transport));

/**
 * **Example** (Say the library server never answered)
 *
 * ```ts import.meta.vitest name="Say the library server never answered"
 * import { LibraryUnreachable } from "@/client/Client"
 *
 * LibraryUnreachable.make({})._tag // => "LibraryUnreachable"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class LibraryUnreachable extends S.TaggedError<LibraryUnreachable, { readonly brand: unique symbol }>(
  $I`LibraryUnreachable`
)(
  "LibraryUnreachable",
  {},
  $I.annoteError<LibraryUnreachable>("LibraryUnreachable", {
    description: "The library server did not answer a read the window opens with, however long the window waited.",
  })
) {}

/**
 * How long a read the window opens with waits for a library server that does
 * not answer yet: again after a quarter second, doubling the wait, six times
 * over, about sixteen seconds in all.
 *
 * **Example** (Give up at once in a test)
 *
 * ```ts import.meta.vitest name="Give up at once in a test"
 * import { LabClient, Patience } from "@/client/Client"
 * import * as Layer from "effect/Layer"
 * import * as Schedule from "effect/Schedule"
 *
 * const impatient = Layer.merge(LabClient.http, Layer.succeed(Patience, Schedule.recurs(0)))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const Patience = Context.Reference<Schedule.Schedule<unknown>>($I`Patience`, {
  defaultValue: (): Schedule.Schedule<unknown> =>
    Schedule.exponential(Duration.millis(250)).pipe(Schedule.upTo({ times: 6 })),
});

/**
 * The reactivity key every read built with {@link booted} answers to, so
 * {@link reconnect} reads them all again.
 *
 * **Example** (Read the parties again on reconnect)
 *
 * ```ts import.meta.vitest name="Read the parties again on reconnect"
 * import { booted, LabClient, library, runtime } from "@/client/Client"
 * import * as Atom from "effect/reactivity/Atom"
 *
 * const parties = runtime
 *   .atom(booted(LabClient.use((client) => client("PartyList", {}))))
 *   .pipe(Atom.withReactivity(["parties", library]))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const library = "library";

/**
 * How long a stored change stays pending for the read that follows it, so a
 * read that never settles cannot hold a control busy.
 *
 * **Example** (Wait five seconds for the read after a change)
 *
 * ```ts import.meta.vitest name="Wait five seconds for the read after a change"
 * import { rereadWait } from "@/client/Client"
 * import * as Duration from "effect/Duration"
 *
 * Duration.toSeconds(rereadWait) // => 5
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const rereadWait = Duration.seconds(5);

const isTransport = S.is(RpcClientError);

const unreachable = Cause.fail(LibraryUnreachable.make({}));

/**
 * Makes a read the window opens with wait out a library server that does not
 * answer yet.
 *
 * **Details**
 *
 * Only a failure to reach the server is tried again, on {@link Patience};
 * a refusal from the server stands at once. While it waits, the atom holds a
 * waiting {@link LibraryUnreachable}, with the last answer it had; once
 * {@link Patience} runs out the failure stops waiting.
 *
 * **Example** (Wait for the server before listing the parties)
 *
 * ```ts import.meta.vitest name="Wait for the server before listing the parties"
 * import { booted, LabClient, runtime } from "@/client/Client"
 *
 * const parties = runtime.atom(booted(LabClient.use((client) => client("PartyList", {}))))
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const booted = <A, E, R>(read: Effect.Effect<A, E, R>) =>
  Effect.fnUntraced(function* (get: Atom.AtomContext) {
    const patience = yield* Patience;
    const waiting = Effect.sync(() =>
      get.setSelf(
        AsyncResult.failureWithPrevious(unreachable, {
          previous: get.self<AsyncResult.AsyncResult<A, LibraryUnreachable>>(),
          waiting: true,
        })
      )
    );
    return yield* read.pipe(
      Effect.tapError((error) => (isTransport(error) ? waiting : Effect.void)),
      Effect.retry({ schedule: patience, while: isTransport }),
      Effect.catchIf(isTransport, () => Effect.fail(LibraryUnreachable.make({})))
    );
  });

/**
 * Reads again everything the window opened with, after the library server
 * did not answer.
 *
 * **Example** (Try the server again)
 *
 * ```ts import.meta.vitest name="Try the server again"
 * import { reconnect } from "@/client/Client"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const again = (registry: AtomRegistry.AtomRegistry) => registry.set(reconnect, undefined)
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const reconnect = runtime.fn<void>()(() => Reactivity.invalidate([library]));
