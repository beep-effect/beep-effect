/**
 * `beep vendor` command group: `alchemy check` proves the vendored Alchemy archives match their pin, and
 * `alchemy repin` moves the pin to the build of one upstream commit.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError"
import { printLines } from "@beep/repo-cli-kit/cli/Printer"
import { DomainError, findRepoRoot } from "@beep/repo-utils"

import { resolveBeepCacheRoot } from "../../internal/repo-run/BeepCacheRoot.ts"
import { alchemyCheck } from "./internal/AlchemyCheck.ts"
import { installWithoutRegistry } from "./internal/AlchemyInstall.ts"
import { alchemyRepin } from "./internal/AlchemyRepin.ts"
import { AlchemyUpstream } from "./internal/AlchemyUpstream.service.ts"
import { RefusingProxy } from "./internal/RefusingProxy.service.ts"
import { VendorRuns } from "./internal/VendorRuns.service.ts"

const reported = <A, R>(effect: Effect.Effect<A, DomainError, R>) =>
  effect.pipe(
    Effect.catchTag("DomainError", (error) =>
      Console.error(error.message).pipe(Effect.andThen(failWithReportedExit(error.message)))
    )
  )

const repositoryRoot = findRepoRoot().pipe(Effect.mapError(DomainError.newCauseMessage("No repository root was found")))

const installFolder = Effect.gen(function* () {
  const path = yield* Path.Path
  const cacheRoot = yield* resolveBeepCacheRoot().pipe(
    Effect.mapError(DomainError.newCauseMessage("No cache folder for the install proof"))
  )
  return path.join(cacheRoot, "beep", "vendor-alchemy")
})

const installFlag = Flag.Boolean("install").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Also install a copy of the repository, frozen and from an empty cache, behind a proxy that refuses the build registry"
  )
)

const alchemyCheckCommand = Command.make(
  "check",
  { install: installFlag },
  Effect.fn(function* ({ install }) {
    const root = yield* repositoryRoot
    const pin = yield* alchemyCheck(root)
    if (!install) return
    const work = yield* installFolder
    yield* installWithoutRegistry({ root, pin, work })
  }, reported)
).pipe(
  Command.withDescription(
    "Prove the vendored Alchemy archives, the overrides, the workspaces, bun.lock and the README agree with sources.json"
  ),
  Command.provide(Layer.mergeAll(VendorRuns.layer, RefusingProxy.layer))
)

const alchemyRepinCommand = Command.make(
  "repin",
  {
    target: Argument.String("target").pipe(
      Argument.withDescription("main, a commit of 7 to 40 hex digits, or pr:<number>[:<commit>]")
    ),
    install: installFlag
  },
  Effect.fn(function* ({ target, install }) {
    const root = yield* repositoryRoot
    const folder = install ? O.some(installFolder) : O.none()
    const work = yield* Effect.transposeOption(folder)
    yield* alchemyRepin({ root, target, install: work })
  }, reported)
).pipe(
  Command.withDescription("Move the vendored Alchemy archives to the build of one upstream commit"),
  Command.provide(Layer.mergeAll(AlchemyUpstream.layer, VendorRuns.layer, RefusingProxy.layer))
)

const alchemyCommand = Command.make("alchemy", {}, () =>
  printLines([
    "Alchemy vendor commands:",
    "- bun run beep vendor alchemy check [--install]",
    "- bun run beep vendor alchemy repin <main|commit|pr:N[:commit]> [--install]"
  ])
).pipe(
  Command.withDescription("Alchemy packages kept as archives from one upstream commit"),
  Command.withSubcommands([alchemyCheckCommand, alchemyRepinCommand])
)

/**
 * `beep vendor` command group.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the vendor command name"
 * import { vendorCommand } from "@beep/repo-cli/commands/Vendor"
 *
 * vendorCommand.name // => "vendor"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const vendorCommand = Command.make("vendor", {}, () =>
  printLines([
    "Vendor commands:",
    "- bun run beep vendor alchemy check [--install]",
    "- bun run beep vendor alchemy repin <main|commit|pr:N[:commit]> [--install]"
  ])
).pipe(
  Command.withDescription("Upstream packages kept as archives pinned to one commit"),
  Command.withSubcommands([alchemyCommand])
)
