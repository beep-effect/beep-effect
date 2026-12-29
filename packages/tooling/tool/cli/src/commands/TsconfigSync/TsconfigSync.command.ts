/**
 * tsconfig-sync command - synchronize workspace tsconfig references, check-overlay references, and root aliases.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { findRepoRoot } from "@beep/repo-utils";
import { A } from "@beep/utils";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { TsconfigSyncRunOptions } from "./TsconfigSync.schemas.ts";
import { syncTsconfigAtRoot } from "./TsconfigSync.service.ts";

/**
 * CLI command for synchronizing root and workspace tsconfig state.
 *
 * **Example** (Run the tsconfig-sync command)
 *
 * ```ts
 * import { tsconfigSyncCommand } from "@beep/repo-cli/commands/TsconfigSync"
 * import * as Command from "effect/cli/Command";
 * import * as Effect from "effect/Effect";
 * const run = Command.run(tsconfigSyncCommand, { version: "0.0.0" })
 * console.log(Effect.isEffect(run)) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const tsconfigSyncCommand = Command.make(
  "tsconfig-sync",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Validate drift without writing files (non-zero exit on drift)")
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Apply file changes (default behavior)")
    ),
  },
  Effect.fn(function* ({ check }) {
    const rootDir = yield* findRepoRoot();
    yield* syncTsconfigAtRoot(rootDir, TsconfigSyncRunOptions.make({ mode: check ? "check" : "sync" })).pipe(
      Effect.catchTags({
        TsconfigSyncDriftError: Effect.fn(function* (error) {
          yield* Console.error(`tsconfig-sync: ${error.summary}`);
          return yield* failWithReportedExit(`tsconfig-sync: ${error.summary}`);
        }),
        TsconfigSyncCycleError: Effect.fn(function* (error) {
          yield* Console.error(`tsconfig-sync: ${error.message}`);
          for (const cycle of error.cycles) {
            yield* Console.error(`  cycle: ${A.join(cycle, " -> ")}`);
          }
          return yield* failWithReportedExit(`tsconfig-sync: ${error.message}`);
        }),
      })
    );
  })
).pipe(
  Command.withDescription(
    "Synchronize repo-managed config files including root tsconfig references, aliases, syncpack, package check and test references, the generated Vitest alias data, and the generated Fallow boundary config"
  )
);
