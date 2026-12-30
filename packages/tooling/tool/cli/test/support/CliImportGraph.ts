/**
 * Source inputs for the CLI command dependency tests.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

/**
 * Read the private identity module shared by CLI commands.
 *
 * **Example** (Check the identity module path)
 *
 * ```ts
 * import { NodeServices } from "@effect/platform-node"
 * import { expect, it } from "@effect/vitest"
 * import * as Effect from "effect/Effect"
 * import { cliIdentitySource } from "./CliImportGraph.ts"
 *
 * it.layer(NodeServices.layer)("CLI imports", (it) => {
 *   it.effect("reads the private identity", Effect.fnUntraced(function* () {
 *     const [name] = yield* cliIdentitySource
 *     expect(name).toBe("internal/RepoCliId.ts")
 *   }))
 * })
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const cliIdentitySource = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const name = "internal/RepoCliId.ts"
  const source = yield* fs.readFileString(path.resolve(import.meta.dirname, "../../src", name))
  return [name, source] as const
})
