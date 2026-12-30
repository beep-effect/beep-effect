/**
 * Who the output is for: a person at a terminal, an AI agent, or a CI job.
 *
 * **Details**
 *
 * The audience is decided once, from a valid override variable when the caller names one, else from the
 * `CurrentRuntimeEnv` snapshot (an agent, then CI, then a human), and provided as one immutable value.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { $RuntimeEnvId } from "@beep/identity/packages"
import { LiteralKit } from "@beep/schema/LiteralKit"

import type { RuntimeEnv } from "./RuntimeEnv.ts"
import { CurrentRuntimeEnv } from "./RuntimeEnv.ts"

const $I = $RuntimeEnvId.create("Audience")

/**
 * **Example** (Validate an audience literal)
 *
 * ```ts
 * import { AudienceKind } from "@beep/runtime-env/Audience";
 * import * as S from "effect/Schema";
 * console.log(S.is(AudienceKind)("agent")) // true
 * ```
 *
 * @category schemas
 */
export const AudienceKind = LiteralKit(["human", "agent", "ci"]).pipe(
  $I.annoteSchema("AudienceKind", {
    description: "Who the output is for: a person at a terminal, an AI agent, or a CI job."
  })
)

/**
 * Identifies whether output is intended for a human, an AI agent, or CI.
 *
 * @category type-level
 */
export type AudienceKind = typeof AudienceKind.Type

/**
 * **Example** (Validate a flag source)
 *
 * ```ts
 * import { AudienceSource } from "@beep/runtime-env/Audience";
 * import * as S from "effect/Schema";
 * console.log(S.is(AudienceSource)("flag")) // true
 * ```
 *
 * @category schemas
 */
export const AudienceSource = LiteralKit(["override", "detected", "flag"]).pipe(
  $I.annoteSchema("AudienceSource", {
    description: "What decided the audience: an environment override, detection, or a flag."
  })
)

/**
 * Identifies whether an override, detection, or a flag selected the audience.
 *
 * @category type-level
 */
export type AudienceSource = typeof AudienceSource.Type

const isAudienceKind = S.is(AudienceKind)

/**
 * **Example** (Validate an audience snapshot)
 *
 * ```ts
 * import { AudienceShape } from "@beep/runtime-env/Audience";
 * import * as S from "effect/Schema";
 * console.log(S.is(AudienceShape)({ kind: "agent", source: "detected" })) // true
 * ```
 *
 * @category schemas
 */
export class AudienceShape extends S.Opaque<AudienceShape, { readonly brand: unique symbol }>()(
  S.Struct({
    /** Who the output is for. */
    kind: AudienceKind.pipe($I.annoteKey("AudienceShape.kind", { description: "Who the output is for." })),
    /**
     * What decided the kind: the override environment variable, detection, or a flag. `Audience.layer` produces
     * `override` or `detected`; `flag` is for a layer stacked on top (a CLI's `--audience` flag re-provides
     * `Audience`), which lets its own consumers tell what spoke last.
     */
    source: AudienceSource.pipe(
      $I.annoteKey("AudienceShape.source", {
        description: "What decided the kind: the override environment variable, detection, or a flag."
      })
    )
  }).pipe(
    $I.annoteSchema("AudienceShape", {
      description: "The immutable audience snapshot provided by the Audience service."
    })
  )
) {}

/**
 * The options {@link Audience.layer} takes.
 *
 * **Example** (Validate plain audience options)
 *
 * ```ts
 * import { AudienceOptions } from "@beep/runtime-env/Audience";
 * import * as S from "effect/Schema";
 * console.log(S.is(AudienceOptions)({ envVar: "OKFIT_AUDIENCE" })) // true
 * ```
 *
 * @category schemas
 */
export class AudienceOptions extends S.Opaque<AudienceOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    /** The environment variable that overrides detection; without it the audience is always detected. */
    envVar: S.optionalKey(S.String).pipe(
      $I.annoteKey("AudienceOptions.envVar", {
        description: "The environment variable that overrides detection; without it the audience is always detected."
      })
    )
  }).pipe(
    $I.annoteSchema("AudienceOptions", {
      description: "Options naming the optional audience override environment variable."
    })
  )
) {}

/**
 * @category type-level
 */
export declare namespace AudienceOptions {
  /**
   * The plain, unbranded options shape {@link Audience.layer} accepts, so a caller can pass an object literal.
   *
   * @category type-level
   */
  export type Encoded = typeof AudienceOptions.Encoded
}

/** The audience the override variable names, or `detected` when it is unset, empty or invalid (which warns once). */
const overridden = Effect.fnUntraced(function* (envVar: string, detected: AudienceShape) {
  const raw = yield* Config.option(Config.String(envVar)).pipe(Effect.orElseSucceed(O.none<string>))
  if (O.isNone(raw) || raw.value === "") return detected

  const value = Str.toLowerCase(raw.value)
  if (isAudienceKind(value)) return AudienceShape.make({ kind: value, source: "override" })

  yield* Effect.logWarning(`${envVar}=${raw.value} is not one of ${A.join(AudienceKind.literals, "|")}; ignoring it`)
  return detected
})

/**
 * Who the output is for, decided once.
 *
 * **Details**
 *
 * Precedence: a valid override environment variable, then an agent, then CI, then a human, so an agent inside a
 * CI job gets agent output. A human typing a command inside an agent-detected shell is still detected as an
 * agent, never refused: the override variable flips it back. The shape is one immutable value, so the service is
 * provided with `Layer.succeed` and there is no `Layer.mock` to reach for.
 *
 * **Example** (Read the audience kind and detection source)
 *
 * ```ts
 * import { Audience } from "@beep/runtime-env/Audience";
 * import * as Effect from "effect/Effect";
 * const program = Effect.map(Audience, (value) => `${value.kind} (${value.source})`).pipe(
 *   Effect.provide(Audience.layerTest("agent", "detected")),
 * );
 * console.log(Effect.runSync(program)) // agent (detected)
 * ```
 *
 * @category services
 */
export class Audience extends Context.Service<Audience, AudienceShape>()($I`Audience`) {
  /**
   * Decide the audience from `CurrentRuntimeEnv`, and from the override variable named by `options.envVar`.
   *
   * **Details**
   *
   * The variable is read through `Config`, lower-cased and matched against `human`, `agent` and `ci`. An empty
   * or absent variable is unset. An invalid value logs one warning through `Effect.logWarning` and falls back to
   * detection; it never fails the run. That warning is once per layer build, so building the layer a second time
   * warns again. The warning goes through `Effect.logWarning`, and Effect's default logger writes to stdout unless
   * `References.LogToStderr` is set: an MCP server or any stdio-sensitive host must route logs to stderr (the `cli`
   * package's `CliLogger` does). Without `options.envVar` the audience is always detected. A layer-returning function
   * mints a fresh layer per call: call it once and bind the result to a constant.
   *
   * **Example** (Detect an agent through a runtime layer)
   *
   * ```ts
   * import { Audience } from "@beep/runtime-env/Audience";
   * import { CurrentRuntimeEnv } from "@beep/runtime-env/RuntimeEnv";
   * import * as Effect from "effect/Effect";
   * import * as Layer from "effect/Layer";
   * import * as O from "effect/Option";
   * const AudienceLive = Audience.layer().pipe(
   *   Layer.provide(CurrentRuntimeEnv.layerTest({ agent: O.some("claude") })),
   * );
   * const program = Effect.map(Audience, (value) => value.kind).pipe(Effect.provide(AudienceLive));
   * console.log(Effect.runSync(program)) // agent
   * ```
   *
   * Use `options.envVar` to name the override variable.
   *
   * @category layers
   */
  static layer(options?: AudienceOptions.Encoded): Layer.Layer<Audience, never, CurrentRuntimeEnv> {
    return Layer.effect(
      Audience,
      Effect.gen(function* () {
        const runtimeEnv = yield* CurrentRuntimeEnv
        const detected = AudienceShape.make({ kind: Audience.detect(runtimeEnv), source: "detected" })
        return yield* O.match(O.fromUndefinedOr(options?.envVar), {
          onNone: () => Effect.succeed(detected),
          onSome: (envVar) => overridden(envVar, detected)
        })
      })
    )
  }

  /**
   * A fixed audience that touches neither `CurrentRuntimeEnv` nor `Config`.
   *
   * **Details**
   *
   * `source` defaults to `override`, since a test that fixes the kind has decided it. Pass `detected` to test a
   * layer stacked on top, such as a CLI flag that only applies when the environment variable did not decide, or
   * `flag` to test a consumer of that layer's result.
   *
   * **Example** (Fix a flag-selected audience)
   *
   * ```ts
   * import { Audience } from "@beep/runtime-env/Audience";
   * import * as Effect from "effect/Effect";
   * const program = Effect.map(Audience, (value) => value.source).pipe(
   *   Effect.provide(Audience.layerTest("ci", "flag")),
   * );
   * console.log(Effect.runSync(program)) // flag
   * ```
   *
   * Fix the audience with `kind`. The `source` defaults to `override` and also accepts `detected` or
   * `flag`.
   *
   * @category layers
   */
  static readonly layerTest: {
    (kind: AudienceKind, source?: AudienceSource): Layer.Layer<Audience>
    (source?: AudienceSource): (kind: AudienceKind) => Layer.Layer<Audience>
  } = dual(
    (args) => isAudienceKind(args[0]),
    (kind: AudienceKind, source: AudienceSource = "override"): Layer.Layer<Audience> =>
      Layer.succeed(Audience, AudienceShape.make({ kind, source }))
  )

  /**
   * The audience a {@link RuntimeEnv} implies, ignoring any override: an agent, else CI, else a human.
   *
   * **Example** (Prefer an agent over CI)
   *
   * ```ts
   * import { Audience } from "@beep/runtime-env/Audience";
   * import { RuntimeEnv } from "@beep/runtime-env/RuntimeEnv";
   * const env = RuntimeEnv.fromRecord({ AI_AGENT: "claude", CI: "1" });
   * console.log(Audience.detect(env)) // agent
   * ```
   *
   * Pass the runtime snapshot as `env`.
   *
   * @category utilities
   */
  static readonly detect = (env: RuntimeEnv): AudienceKind =>
    O.isSome(env.agent) ? "agent" : O.isSome(env.ci) ? "ci" : "human"
}
