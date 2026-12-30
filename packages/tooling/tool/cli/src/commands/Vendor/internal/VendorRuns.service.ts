/**
 * The commands `beep vendor alchemy` runs, such as `bun install`, with their output in the terminal.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as R from "effect/Record"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

import { DomainError } from "@beep/repo-utils"

import { $RepoCliId } from "../../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Vendor/internal/VendorRuns.service")

/**
 * One command to run, in a folder, with extra environment variables.
 *
 * @category models
 * @since 0.0.0
 */
export interface VendorRun {
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string
  readonly env?: R.ReadonlyRecord<string, string> | undefined
}

/**
 * Runs a command and returns its exit code.
 *
 * @category services
 * @since 0.0.0
 */
export interface VendorRunsShape {
  readonly run: (run: VendorRun) => Effect.Effect<number, DomainError>
}

/**
 * Runs the commands of a repin and of the install proof, its output going to the terminal.
 *
 * **Example** (Run bun)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { VendorRuns } from "@beep/repo-cli/test/Vendor"
 *
 * const code = VendorRuns.use((runs) => runs.run({ command: "bun", args: ["--version"], cwd: "." }))
 * console.log(Effect.isEffect(code)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class VendorRuns extends Context.Service<VendorRuns, VendorRunsShape>()($I`VendorRuns`) {
  static readonly layer = Layer.effect(
    VendorRuns,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const run: VendorRunsShape["run"] = ({ command, args, cwd, env }) =>
        spawner
          .exitCode(
            ChildProcess.make(command, args, {
              cwd,
              env: env ?? R.empty<string, string>(),
              extendEnv: true,
              stdin: "inherit",
              stdout: "inherit",
              stderr: "inherit"
            })
          )
          .pipe(
            Effect.mapError((cause) =>
              DomainError.newMessage(`${command} could not be run: ${Formatter.format(cause)}`)
            )
          )
      return VendorRuns.of({ run })
    })
  )
}
