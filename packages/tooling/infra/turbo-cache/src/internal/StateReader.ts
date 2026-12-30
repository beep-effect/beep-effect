/**
 * Read a deployed cache's state without ever creating or upgrading the store.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as ConfigProvider from "effect/ConfigProvider"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { AlchemyContext } from "alchemy/AlchemyContext"
import { AuthProvidersLive } from "alchemy/Auth/Registry"
import * as State from "alchemy/State"

type AlchemyContextShape = Context.Service.Shape<typeof AlchemyContext>

const readOnlyStore = (context: AlchemyContextShape): AlchemyContextShape => ({
  ...context,
  updateStateStore: false
})

const promptsFailUnderCi = (fallback: ConfigProvider.ConfigProvider) =>
  ConfigProvider.fromUnknown({ CI: true }).pipe(ConfigProvider.orElse(fallback))

/**
 * Run an effect with state provisioning off: a missing or outdated store fails
 * instead of being created or upgraded, whatever the caller's context says.
 *
 * **Example** (Disable provisioning for an effect)
 *
 * ```ts
 * import { ok } from "node:assert"
 * import * as Effect from "effect/Effect"
 * import { withoutStateProvisioning } from "./StateReader.ts"
 *
 * const read = withoutStateProvisioning(Effect.succeed("cached"))
 * ok(Effect.isEffect(read))
 * ```
 *
 * @category utilities
 */
export const withoutStateProvisioning = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.updateService(AlchemyContext, readOnlyStore),
    Effect.updateService(ConfigProvider.ConfigProvider, promptsFailUnderCi)
  )

/**
 * The given state store layer with auth providers registered and provisioning
 * off, the shape `alchemy state read` uses.
 *
 * **Example** (Build a read-only layer)
 *
 * ```ts
 * import { ok } from "node:assert"
 * import * as Layer from "effect/Layer"
 * import { inMemoryState } from "alchemy/State"
 * import { readOnlyStateLayer } from "./StateReader.ts"
 *
 * const layer = readOnlyStateLayer(inMemoryState())
 * ok(Layer.isLayer(layer))
 * ```
 *
 * @category layers
 */
export const readOnlyStateLayer = <E, R>(state: Layer.Layer<State.State, E, R>) =>
  state.pipe(
    Layer.provide(AuthProvidersLive),
    Layer.updateService(AlchemyContext, readOnlyStore),
    Layer.updateService(ConfigProvider.ConfigProvider, promptsFailUnderCi)
  )

/**
 * Build the store once in the caller's scope and return its `State` service.
 *
 * **Gotchas**
 *
 * The store lives only as long as the caller's scope: build the Alchemist
 * services and run every read inside that one scope, or the store closes
 * before the reads.
 *
 * **Example** (Scope a state read)
 *
 * ```ts
 * import { ok } from "node:assert"
 * import * as Effect from "effect/Effect"
 * import { inMemoryState } from "alchemy/State"
 * import { deployedCacheState } from "./StateReader.ts"
 *
 * const read = Effect.scoped(deployedCacheState(inMemoryState()))
 * ok(Effect.isEffect(read))
 * ```
 *
 * @category utilities
 */
export const deployedCacheState = Effect.fn("TurboCache.deployedCacheState")(function* <E, R>(
  state: Layer.Layer<State.State, E, R>
) {
  const context = yield* state.pipe(readOnlyStateLayer, Layer.build)
  return yield* Context.get(context, State.State)
})
