/**
 * Schema-first contracts for argv-first lazy command dispatch.
 *
 * **Details**
 *
 * The dispatch manifest maps every top-level `beep` group to a dynamic import
 * of its `commands/<Group>` facade plus the static help fields the root help
 * page renders. These schemas are the data half of that manifest: the help
 * fields a group contributes to `beep --help`, the runtime services a group
 * needs built before it runs, and the dispatch decision read from argv. They
 * depend on nothing in repo-cli so the manifest can move to the composition
 * app unchanged.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema"

import { $RepoCliId } from "../RepoCliId.ts"

const $I = $RepoCliId.create("internal/dispatch/Dispatch.schemas")

/**
 * Repo-cli runtime services a command group may need beyond the platform base.
 *
 * **Details**
 *
 * The platform base (Bun services, HTTP client, crypto) is built for every
 * route. Each key here names one extra Layer the bin builds only when the
 * dispatched group declares it: `fs-utils` is `FsUtilsLive`, `ts-morph` is
 * `TSMorphServiceLive` and `command-tree` is the
 * eager root command as `CommandTree`.
 *
 * **Example** (Validate a service name)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RuntimeService } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(S.is(RuntimeService)("fs-utils")) // true
 * ```
 *
 * @category models
 */
export const RuntimeService = LiteralKit(["fs-utils", "ts-morph", "command-tree"]).pipe(
  $I.annoteSchema("RuntimeService", {
    description: "A repo-cli runtime Layer a command group needs built before it runs."
  })
)

/**
 * @category models
 */
export type RuntimeService = typeof RuntimeService.Type

/**
 * The help fields one top-level group contributes to the root help page.
 *
 * **Details**
 *
 * These mirror the fields `effect/cli` reads from a subcommand when it renders
 * its parent's help and its unknown-subcommand suggestions: name, alias, short
 * description, description and the unlisted bit. A stub command built from
 * them renders `beep --help` byte-identically to the real group without
 * importing it. The manifest drift test compares every entry with the real
 * command tree.
 *
 * **Example** (Name a help entry)
 *
 * ```ts
 * import { CommandGroupHelp } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(CommandGroupHelp.make({ name: "ci" }).name) // "ci"
 * ```
 *
 * @category models
 */
export class CommandGroupHelp extends S.Opaque<CommandGroupHelp, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.NonEmptyString,
    description: S.optionalKey(S.String),
    shortDescription: S.optionalKey(S.String),
    alias: S.optionalKey(S.NonEmptyString),
    unlisted: S.optionalKey(S.Boolean)
  }).pipe(
    $I.annoteSchema("CommandGroupHelp", {
      description: "Static root-help fields of one top-level beep command group."
    })
  )
) {}

/**
 * What argv asks the dispatcher to load.
 *
 * **Details**
 *
 * - `group`: one named group runs; only its facade is imported and only its
 *   runtime services are built.
 * - `root`: no group is named (`beep`, `beep --help`, `beep --version`) or the
 *   named group is unknown; the root renders from stubs alone, which keeps the
 *   unknown-subcommand suggestions identical.
 * - `full-tree`: a root flag that walks every group (`--completions`,
 *   `--wizard`) is present, so every group is imported as before.
 * - `quality-task`: a root quality task (`beep build`, `beep lint`, ...) that
 *   `commands/Quality/Tasks.ts` parses and runs without any command group.
 *
 * **Example** (Select the root alone)
 *
 * ```ts
 * import { DispatchTarget } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(DispatchTarget.cases.root.make({})._tag) // "root"
 * ```
 *
 * @category models
 */
export const DispatchTarget = S.TaggedUnion({
  group: { name: S.NonEmptyString },
  root: {},
  "full-tree": {},
  "quality-task": {}
}).pipe(
  $I.annoteSchema("DispatchTarget", {
    description: "The command groups argv asks the lazy dispatcher to import."
  })
)

/**
 * @category models
 */
export type DispatchTarget = typeof DispatchTarget.Type
