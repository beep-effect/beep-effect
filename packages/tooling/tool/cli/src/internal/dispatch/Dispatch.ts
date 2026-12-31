/**
 * Argv-first lazy dispatch over the command-group manifest.
 *
 * **Details**
 *
 * Dispatch runs before any Effect runtime or Layer exists, so it is a set of
 * pure functions over argv and the manifest rather than a `Context.Service`:
 * {@link resolveDispatchTarget} reads argv, {@link dispatchRuntimeServices}
 * names the Layers to build, {@link loadDispatchTarget} imports only the
 * groups the target names, and {@link makeRootCommand}
 * composes the `beep-cli` root from the loaded groups plus help-only stubs
 * for the rest. The stubs carry each group's static help fields, so root help
 * and unknown-subcommand suggestions render exactly as the eager tree did.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as R from "effect/Record"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"

import { CliColor } from "@beep/cli-kit/CliColor"

import { QUALITY_TASK_NAMES, commandGroupRoutes } from "./Dispatch.manifest.ts"
import type { CommandGroupHelp, RuntimeService } from "./Dispatch.schemas.ts"
import { DispatchTarget } from "./Dispatch.schemas.ts"
import { ROOT_VALUE_FLAG_NAMES } from "./RootFlags.ts"

/**
 * Name of the root command, shown in every usage line.
 *
 * **Example** (Read the root command name)
 *
 * ```ts
 * import { ROOT_COMMAND_NAME } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(ROOT_COMMAND_NAME) // "beep-cli"
 * ```
 *
 * @category configuration
 */
export const ROOT_COMMAND_NAME = "beep-cli"

/**
 * Description of the root command, shown at the top of `beep --help`.
 *
 * **Example** (Read the help description)
 *
 * ```ts
 * import { ROOT_COMMAND_DESCRIPTION } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(ROOT_COMMAND_DESCRIPTION) // "CLI tool for managing beep-effect monorepo packages"
 * ```
 *
 * @category configuration
 */
export const ROOT_COMMAND_DESCRIPTION = "CLI tool for managing beep-effect monorepo packages"

/**
 * The help formatter every `beep-cli` command renders with.
 *
 * **Details**
 *
 * `CliColor.formatterLayer` with `globalFlags: "summary"`: the root's
 * `--help` keeps the five built-in global flags in full, and every other
 * command's `--help` prints the single line
 * `Run 'beep-cli --help' for global flags` in their place. Colour follows the
 * shared `CliColor` decision. Bound once, so providing it does not re-read
 * that decision per use.
 *
 * **Example** (Identify the formatter layer)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import { rootHelpFormatterLayer } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(Layer.isLayer(rootHelpFormatterLayer)) // true
 * ```
 *
 * @category configuration
 */
export const rootHelpFormatterLayer = CliColor.formatterLayer(R.empty(), { globalFlags: "summary" })

type CommandGroupRoute = (typeof commandGroupRoutes)[number]

const ROOT_GLOBAL_FLAG_NAMES: ReadonlyArray<string> = [
  "--completions",
  "--help",
  "--log-level",
  "--version",
  "-h",
  "-v"
]

export { ROOT_VALUE_FLAG_NAMES } from "./RootFlags.ts"

const FULL_TREE_FLAG_NAMES: ReadonlyArray<string> = ["--completions", "--wizard"]

const isFlagNamed =
  (names: ReadonlyArray<string>) =>
  (token: string): boolean =>
    A.contains(names, token) || A.some(names, (name) => Str.startsWith(`${name}=`)(token))

const isRootGlobalFlag = isFlagNamed(ROOT_GLOBAL_FLAG_NAMES)
const isFullTreeFlag = isFlagNamed(FULL_TREE_FLAG_NAMES)

const isQualityTaskInvocation = (argv: ReadonlyArray<string>): boolean =>
  O.exists(A.get(argv, 0), (name) => A.contains(QUALITY_TASK_NAMES, name)) &&
  !A.some(argv, isRootGlobalFlag) &&
  !(argv[0] === "lint" && O.exists(A.get(argv, 1), P.not(Str.startsWith("-"))))

const firstPositional = (argv: ReadonlyArray<string>, index: number): O.Option<string> =>
  O.flatMap(A.get(argv, index), (token) =>
    token === "--"
      ? O.none()
      : A.contains(ROOT_VALUE_FLAG_NAMES, token)
        ? firstPositional(argv, index + 2)
        : Str.startsWith("-")(token)
          ? firstPositional(argv, index + 1)
          : O.some(token)
  )

/**
 * Find the route a token names, by group name or alias.
 *
 * - `token` — A group name or alias from argv.
 * - Result — The matching manifest route, if any.
 *
 * **Example** (Recognize a registered group)
 *
 * ```ts
 * import * as Option from "effect/Option"
 * import { findCommandGroupRoute } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(Option.isSome(findCommandGroupRoute("ci"))) // true
 * ```
 *
 * @category utilities
 */
export const findCommandGroupRoute = (token: string): O.Option<CommandGroupRoute> =>
  A.findFirst(commandGroupRoutes, ({ help }) => help.name === token || help.alias === token)

/**
 * Decide which command groups argv needs, ignoring the quality-task route.
 *
 * - `argv` — Process arguments after the bin path.
 * - Result — The group to load, the root alone, or the full tree.
 *
 * **Example** (Resolve a group after a flag value)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { resolveCommandTarget } from "@beep/repo-cli/test/Dispatch"
 *
 * deepStrictEqual(resolveCommandTarget(["--log-level", "debug", "ci", "--help"]), { _tag: "group", name: "ci" })
 * ```
 *
 * @category utilities
 */
export const resolveCommandTarget = (argv: ReadonlyArray<string>): DispatchTarget =>
  A.some(argv, isFullTreeFlag)
    ? DispatchTarget.cases["full-tree"].make({})
    : pipe(
        firstPositional(argv, 0),
        O.flatMap(findCommandGroupRoute),
        O.match({
          onNone: () => DispatchTarget.cases.root.make({}),
          onSome: ({ help }) => DispatchTarget.cases.group.make({ name: help.name })
        })
      )

/**
 * Decide what argv dispatches to: a root quality task, or the groups {@link resolveCommandTarget} picks.
 *
 * **Details**
 *
 * `beep build|check|test|lint|audit|coverage ...` without a root flag is a
 * quality task, except `beep lint <word>`, which is the lint group: it runs
 * the policy subcommand the word names, or refuses an unknown word instead of
 * starting the repo-wide sweep. The caller still parses the task invocation and falls back to
 * {@link resolveCommandTarget} when it does not parse.
 *
 * A root flag keeps argv off the quality-task route, so `beep lint --log-level debug`
 * resolves to the lint group with no subcommand. That group's handler exits 1
 * and points to `bun run lint` rather than reporting a sweep that never ran.
 *
 * - `argv` — Process arguments after the bin path.
 *
 * **Example** (Select the quality task runner)
 *
 * ```ts
 * import { resolveDispatchTarget } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(resolveDispatchTarget(["build"])._tag) // "quality-task"
 * ```
 *
 * @category utilities
 */
export const resolveDispatchTarget = (argv: ReadonlyArray<string>): DispatchTarget =>
  isQualityTaskInvocation(argv) ? DispatchTarget.cases["quality-task"].make({}) : resolveCommandTarget(argv)

/**
 * A help-only command carrying one group's static root-help fields.
 *
 * **Details**
 *
 * The stub has no flags, arguments or handler. It is only ever listed in the
 * root help page and matched by unknown-subcommand suggestions; the dispatcher
 * never routes argv into a stub.
 *
 * - `help` — The group's static help fields.
 * - Result — A command that renders like the real group in its parent's help.
 *
 * **Example** (Create a help entry without loading CI)
 *
 * ```ts
 * import { CommandGroupHelp, makeStubCommand } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(makeStubCommand(CommandGroupHelp.make({ name: "ci" })).name) // "ci"
 * ```
 *
 * @category constructors
 */
export const makeStubCommand = (help: CommandGroupHelp): Command.Command.Any => {
  const named = Command.make(help.name)
  const described = help.description === undefined ? named : Command.withDescription(named, help.description)
  const short =
    help.shortDescription === undefined ? described : Command.withShortDescription(described, help.shortDescription)
  const aliased = help.alias === undefined ? short : Command.withAlias(short, help.alias)
  return help.unlisted === true ? Command.unlisted(aliased) : aliased
}

const routesForTarget = (target: DispatchTarget): ReadonlyArray<CommandGroupRoute> =>
  DispatchTarget.match(target, {
    group: ({ name }) => A.filter(commandGroupRoutes, ({ help }) => help.name === name),
    root: () => A.empty(),
    "full-tree": () => commandGroupRoutes,
    "quality-task": () => A.empty()
  })

/**
 * The runtime services the groups a target names declare, read from the manifest without importing them.
 *
 * - `target` — The resolved dispatch target.
 * - Result — The union of the selected routes' runtime services.
 *
 * **Example** (Check the CI file service)
 *
 * ```ts
 * import * as HashSet from "effect/HashSet"
 * import { dispatchRuntimeServices, resolveDispatchTarget } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(HashSet.has(dispatchRuntimeServices(resolveDispatchTarget(["ci"])), "fs-utils")) // true
 * ```
 *
 * @category utilities
 */
export const dispatchRuntimeServices = (target: DispatchTarget): HashSet.HashSet<RuntimeService> =>
  HashSet.fromIterable(A.flatMap(routesForTarget(target), ({ services }) => services))

/**
 * Import only the groups a dispatch target names.
 *
 * - `target` — The resolved dispatch target.
 * - Result — The imported group commands keyed by group name.
 *
 * **Example** (Load the root without any groups)
 *
 * ```ts
 * import * as HashMap from "effect/HashMap"
 * import * as Effect from "effect/Effect"
 * import { DispatchTarget, loadDispatchTarget } from "@beep/repo-cli/test/Dispatch"
 *
 * const commands = await Effect.runPromise(loadDispatchTarget(DispatchTarget.cases.root.make({})))
 * console.log(HashMap.size(commands)) // 0
 * ```
 *
 * @category utilities
 */
export const loadDispatchTarget = Effect.fnUntraced(function* (target: DispatchTarget) {
  const selected = routesForTarget(target)
  const commands = yield* Effect.forEach(selected, ({ load }) => Effect.promise(load), { concurrency: "unbounded" })
  return HashMap.fromIterable(
    A.zip(
      A.map(selected, ({ help }) => help.name),
      commands
    )
  )
})

/**
 * Compose the `beep-cli` root from loaded groups, with help-only stubs for every other group.
 *
 * - `commands` — The groups imported for this invocation, keyed by group name.
 * - Result — The root command handed to `Command.run`, its subcommands in manifest order.
 *
 * **Example** (Build the root with help stubs)
 *
 * ```ts
 * import * as HashMap from "effect/HashMap"
 * import { makeRootCommand } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(makeRootCommand(HashMap.empty()).name) // "beep-cli"
 * ```
 *
 * @category constructors
 */
export const makeRootCommand = (commands: HashMap.HashMap<string, Command.Command.Any>) =>
  Command.make(ROOT_COMMAND_NAME).pipe(
    Command.withDescription(ROOT_COMMAND_DESCRIPTION),
    Command.withSubcommands(
      A.map(commandGroupRoutes, ({ help }) =>
        O.getOrElse(HashMap.get(commands, help.name), () => makeStubCommand(help))
      )
    )
  ) as Command.Command<typeof ROOT_COMMAND_NAME, {}, {}, never, never>
