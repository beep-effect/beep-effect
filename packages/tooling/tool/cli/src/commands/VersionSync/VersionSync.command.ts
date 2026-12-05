/**
 * Version synchronization CLI command.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { resolveRunMode } from "@beep/repo-cli-kit/cli/RunMode";
import { findRepoRoot } from "@beep/repo-utils";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { handleVersionSync } from "./internal/Handler.ts";
import { checkBunRuntimeVersion } from "./VersionSync.runtime.ts";
import { VersionSyncOptions } from "./VersionSync.schemas.ts";
import type { VersionSyncMode } from "./VersionSync.schemas.ts";

/**
 * Resolve command mode from flags.
 *
 * @param write - Whether `--write` was passed.
 * @param dryRun - Whether `--dry-run` was passed.
 * @returns The resolved command execution mode.
 * @category utilities
 * @since 0.0.0
 */
const resolveMode = (write: boolean, dryRun: boolean): VersionSyncMode =>
  resolveRunMode(
    [
      [write && dryRun, "dry-run"],
      [write && !dryRun, "write"],
    ],
    "check"
  );

/**
 * CLI command for synchronizing version pins across the monorepo.
 *
 * **Example** (Run version sync command)
 *
 * ```ts
 * import { versionSyncCommand } from "@beep/repo-cli/commands/VersionSync"
 * import * as Command from "effect/cli/Command";
 * import * as Effect from "effect/Effect";
 * const run = Command.run(versionSyncCommand, { version: "0.0.0" })
 * console.log(Effect.isEffect(run)) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const versionSyncCommand = Command.make(
  "version-sync",
  {
    checkRuntime: Flag.Boolean("check-runtime").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Only verify that bun --version matches the repository .bun-version")
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withAlias("w"),
      Flag.withDescription("Apply version updates (without this, only reports drift)")
    ),
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDefault(false),
      Flag.withAlias("d"),
      Flag.withDescription("Show what --write would do without modifying files")
    ),
    skipNetwork: Flag.Boolean("skip-network").pipe(
      Flag.withDefault(false),
      Flag.withAlias("s"),
      Flag.withDescription("Skip upstream version resolution (only check internal consistency)")
    ),
    bunOnly: Flag.Boolean("bun-only").pipe(Flag.withDefault(false), Flag.withDescription("Only sync Bun versions")),
    nodeOnly: Flag.Boolean("node-only").pipe(Flag.withDefault(false), Flag.withDescription("Only sync Node versions")),
    dockerOnly: Flag.Boolean("docker-only").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Only sync Docker image versions")
    ),
    biomeOnly: Flag.Boolean("biome-only").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Only sync Biome schema version")
    ),
    effectOnly: Flag.Boolean("effect-only").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Only sync lockstep Effect catalog versions, and a tsrs the catalog @effect/tsgo cannot patch, in the root package.json"
      )
    ),
    turboOnly: Flag.Boolean("turbo-only").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Only sync turbo.json $schema URLs to the installed turbo version")
    ),
  },
  Effect.fn(function* ({
    checkRuntime,
    write,
    dryRun,
    skipNetwork,
    bunOnly,
    nodeOnly,
    dockerOnly,
    biomeOnly,
    effectOnly,
    turboOnly,
  }) {
    const mode = resolveMode(write, dryRun);

    const program = Effect.gen(function* () {
      if (checkRuntime) {
        const foundRepoRoot = yield* findRepoRoot();
        const version = yield* checkBunRuntimeVersion(foundRepoRoot);
        yield* Console.log(`bun-version: .bun-version=${version}; bun --version=${version}`);
        return;
      }
      yield* handleVersionSync(
        VersionSyncOptions.make({ mode, skipNetwork, bunOnly, nodeOnly, dockerOnly, biomeOnly, effectOnly, turboOnly })
      );
    });
    yield* program.pipe(
      Effect.catchTags({
        VersionSyncDriftError: Effect.fn(function* (error) {
          yield* Console.error(`version-sync: ${error.message}`);
          return yield* failWithReportedExit(`version-sync: ${error.message}`);
        }),
        VersionSyncError: Effect.fn(function* (error) {
          yield* Console.error(`version-sync: ${error.message} (${error.file})`);
          return yield* failWithReportedExit(`version-sync: ${error.message}`);
        }),
        NoSuchFileError: Effect.fn(function* (error) {
          yield* Console.error(`version-sync: ${error.message}`);
          return yield* failWithReportedExit(`version-sync: ${error.message}`);
        }),
      })
    );
  })
).pipe(
  Command.withDescription(
    "Detect and fix version drift across Bun runtime pins and checksums, Node pins, CI workflows, Docker images, Biome, the root Effect catalog, and turbo.json schema URLs"
  )
);
