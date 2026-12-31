#!/usr/bin/env bun
/**
 * CLI entry point for the repo command suite.
 *
 * **Details**
 *
 * The Bun platform services and Git layer are shared. Dispatch loads the
 * requested command group and builds only the runtime services it declares.
 * Static help for other groups does not load their implementations.
 *
 * Effect's default loggers wrap the scoped program so layer acquisition and
 * finalizers retain their output format. The outer CLI logger handles the
 * failure report. After finalizers run, teardown restores the shared terminal
 * in case a child process left mouse tracking enabled or stdin in raw mode.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import type * as HashSetType from "effect/HashSet"
import * as Result from "effect/Result"

import type { DispatchTarget, RuntimeService } from "./internal/dispatch/Dispatch.schemas.ts"

const { A, Str } = await import("@beep/utils")

const { BunCrypto, BunHttpClient, BunRuntime, BunServices } = await import("@effect/platform-bun")
const { Git } = await import("@beep/git/Git")
const [ConfigProvider, Console, Effect, Layer, Logger, R, Runtime, { CliRuntime }, { renderCliFailure }] =
  await Promise.all([
    import("effect/ConfigProvider"),
    import("effect/Console"),
    import("effect/Effect"),
    import("effect/Layer"),
    import("effect/Logger"),
    import("effect/Record"),
    import("effect/Runtime"),
    import("@beep/cli-kit/CliRuntime"),
    import("@beep/repo-cli-kit/cli/FailureRendering")
  ])
const { streamConsole } = await import("@beep/repo-cli-kit/cli/Stdout")
const { drainThenExit } = await import("@beep/repo-cli-kit/cli/ExitDrain")
const [Dispatch, { loadQualityTasks }, HashSet, Command] = await Promise.all([
  import("./internal/dispatch/Dispatch.ts"),
  import("./internal/dispatch/Dispatch.manifest.ts"),
  import("effect/HashSet"),
  import("effect/cli/Command")
])
const O = await import("effect/Option")

// decision: git-layer-at-runtime-edge
const BaseLayers = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(BunServices.layer, BunHttpClient.layer, BunCrypto.layer)
)

const ProgramLoggers = Logger.layer([Logger.defaultLogger, Logger.tracerLogger])

const withProgramLoggers = <E, A>(effect: import("effect/Effect").Effect<A, E>) =>
  Effect.scoped(Effect.flatMap(Layer.build(ProgramLoggers), (context) => Effect.provide(effect, context)))

const argv = A.slice(process.argv, { start: 2 })

const restoreSharedTerminal = (): void => {
  if (process.stdout.isTTY) {
    // hazard: a failed cursor reset must still let stdin leave raw mode.
    Result.try(() => process.stdout.write("\u001B[?1000l\u001B[?1002l\u001B[?1003l\u001B[?1006l\u001B[?25h"))
  }
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(false)
  }
}

const applyHostTurboCacheDefaults = (defaults: Readonly<Record<string, string>>): void => {
  for (const [name, value] of R.toEntries(defaults)) Bun.env[name] = value
}

const currentGitOrigin = (): string =>
  Result.getOrElse(
    Result.map(
      Result.try(() =>
        Bun.spawnSync({ cmd: ["git", "remote", "get-url", "origin"], stdout: "pipe", stderr: "ignore" })
      ),
      (result) => (result.success ? Str.trim(result.stdout.toString()) : "")
    ),
    () => ""
  )

const withHostTurboCacheDefaults = Effect.fn("RepoCli.withHostTurboCacheDefaults")(function* <A, E, R>(
  effect: import("effect/Effect").Effect<A, E, R>
) {
  const { configStringOption, isCiSync, loadHostTurboCacheDefaults } = yield* Effect.promise(
    () => import("@beep/repo-cli-kit/cli/EnvConfig")
  )
  const defaults = yield* loadHostTurboCacheDefaults(Bun.env, isCiSync(), currentGitOrigin())
  const configuredApi = yield* configStringOption("TURBO_API")
  const configuredSummary = yield* configStringOption("TURBO_RUN_SUMMARY")
  const selectedApi = O.orElse(O.fromUndefinedOr(defaults.TURBO_API), () => configuredApi)
  const summarize = O.isNone(configuredSummary) && O.exists(selectedApi, Str.startsWith("http://127.0.0.1:"))
  yield* Effect.sync(() =>
    applyHostTurboCacheDefaults(summarize ? R.set(defaults, "TURBO_RUN_SUMMARY", "true") : defaults)
  )
  return yield* effect.pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv()))
})

// decision: force-exit-after-drain
const runRepoCliMain = <E, A>(effect: import("effect/Effect").Effect<A, E>) =>
  BunRuntime.runMain(
    Effect.provideService(
      CliRuntime.main(withProgramLoggers(effect), {
        platform: Layer.empty,
        usageExitCode: 1,
        render: renderCliFailure(argv)
      }),
      Console.Console,
      streamConsole
    ),
    {
      disableErrorReporting: true,
      teardown: (exit, onExit) => {
        Result.try(restoreSharedTerminal)
        Runtime.defaultTeardown(exit, (code) =>
          drainThenExit({
            label: "beep-cli",
            code,
            onDrained: () => {
              onExit(code)
              process.exit(code)
            }
          })
        )
      }
    }
  )

const runtimeLayerFor = Effect.fnUntraced(function* (services: HashSetType.HashSet<RuntimeService>) {
  const needsRepoUtils = HashSet.has(services, "fs-utils") || HashSet.has(services, "ts-morph")
  const repoUtils = needsRepoUtils ? yield* Effect.asSome(Effect.promise(() => import("@beep/repo-utils"))) : O.none()
  const commandTree = HashSet.has(services, "command-tree")
    ? yield* Effect.asSome(
        Effect.promise(() => Promise.all([import("./commands/Docs/index.ts"), import("./commands/Root.ts")]))
      )
    : O.none()
  const extras = A.getSomes([
    O.filter(
      O.map(repoUtils, ({ FsUtilsLive }) => FsUtilsLive),
      () => HashSet.has(services, "fs-utils")
    ),
    O.filter(
      O.map(repoUtils, ({ TSMorphServiceLive }) => TSMorphServiceLive),
      () => HashSet.has(services, "ts-morph")
    ),
    O.map(commandTree, ([{ CommandTree }, { rootCommand }]) => Layer.succeed(CommandTree, rootCommand))
  ])
  return Layer.mergeAll(Layer.empty, ...extras).pipe(Layer.provideMerge(BaseLayers))
})

const commandProgram = (target: DispatchTarget) =>
  Effect.scoped(
    Effect.flatMap(Dispatch.dispatchRuntimeServices(target).pipe(runtimeLayerFor), (layer) =>
      Layer.build(Layer.provideMerge(Dispatch.rootHelpFormatterLayer, layer)).pipe(
        Effect.flatMap(
          Effect.fnUntraced(function* (context) {
            const commands = yield* Dispatch.loadDispatchTarget(target)
            const root = Dispatch.makeRootCommand(commands)
            const program = Command.run(root, { version: "0.0.0" })
            return yield* program.pipe(withHostTurboCacheDefaults, Effect.provide(context))
          })
        )
      )
    )
  )

const dispatchTarget = Dispatch.resolveDispatchTarget(argv)

const qualityTaskInvocation =
  dispatchTarget._tag === "quality-task"
    ? await loadQualityTasks().then(({ parseQualityTaskInvocation, runQualityTask }) =>
        O.map(parseQualityTaskInvocation(argv), (invocation) => runQualityTask(invocation))
      )
    : O.none()

if (O.isSome(qualityTaskInvocation)) {
  runRepoCliMain(
    Effect.scoped(
      Layer.build(BaseLayers).pipe(
        Effect.flatMap((context) =>
          qualityTaskInvocation.value.pipe(withHostTurboCacheDefaults, Effect.provide(context))
        )
      )
    )
  )
} else {
  runRepoCliMain(
    commandProgram(dispatchTarget._tag === "quality-task" ? Dispatch.resolveCommandTarget(argv) : dispatchTarget)
  )
}
