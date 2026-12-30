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
 * @category testing
 */
export const cliIdentitySource = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const name = "internal/RepoCliId.ts"
  const source = yield* fs.readFileString(path.resolve(import.meta.dirname, "../../src", name))
  return [name, source] as const
})
