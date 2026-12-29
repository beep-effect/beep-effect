/**
 * `beep version-sync`: every version written in more than one place equals its one source.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import { VersionSyncError } from "./VersionSync.errors.ts";
import { rewrite } from "./VersionSync.places.ts";
import { pruneTsgoBackups } from "./VersionSync.prune.ts";
import { checkBunRuntimeVersion } from "./VersionSync.runtime.ts";
import { checkVersions } from "./VersionSync.task.ts";
import type { Drift } from "./VersionSync.places.ts";

const PAIR_UNCHECKED =
  "[version-sync] tsrs was not compared: the installed @effect/tsgo is not the catalog's. Run bun install.";

const sentence = ({ file, line, what, found, expected }: Drift): string =>
  `[version-sync] ${file}:${line} ${what}: found ${found}, expected ${expected}`;

const writeDrifts = Effect.fn("VersionSync.writeDrifts")(function* (root: string, drifts: ReadonlyArray<Drift>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const rewritten = yield* Effect.forEach(
    R.toEntries(A.groupBy(drifts, ({ file }) => file)),
    Effect.fnUntraced(function* ([file, own]) {
      const absolute = path.join(root, file);
      const before = yield* fs.readFileString(absolute);
      const text = yield* rewrite({ file, text: before, drifts: own });
      return { absolute, text };
    }),
    { concurrency: 1 }
  ).pipe(VersionSyncError.mapError("Cannot rewrite the versions", root));
  yield* Effect.forEach(rewritten, ({ absolute, text }) => fs.writeFileString(absolute, text), {
    concurrency: 1,
    discard: true,
  }).pipe(VersionSyncError.mapError("Cannot write the versions", root));
  yield* Console.log(`[version-sync] Applied ${A.length(drifts)} update(s).`);
});

const syncVersions = Effect.fn("VersionSync.syncVersions")(function* (
  root: string,
  flags: { readonly dryRun: boolean; readonly skipNetwork: boolean; readonly write: boolean }
) {
  const { checked, drifts, pairChecked } = yield* checkVersions(root, flags.skipNetwork);
  yield* printLines([...A.map(drifts, sentence), ...(pairChecked ? [] : [PAIR_UNCHECKED])]);
  if (A.isReadonlyArrayEmpty(drifts)) {
    return yield* Console.log(`[version-sync] ok: ${checked} places agree with their source`);
  }
  if (flags.dryRun) {
    return;
  }
  const written = flags.write ? A.filter(drifts, ({ writable }) => writable) : [];
  if (A.isReadonlyArrayNonEmpty(written)) {
    yield* writeDrifts(root, written);
  }
  const left = A.length(drifts) - A.length(written);
  if (left > 0) {
    const message = `version-sync: Version drift detected: ${left} item(s) need updating`;
    yield* Console.error(message);
    return yield* failWithReportedExit(message);
  }
});

/**
 * CLI command that finds and rewrites versions that differ from their source.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the version-sync command name"
 * import { versionSyncCommand } from "@beep/repo-cli/commands/VersionSync"
 *
 * versionSyncCommand.name // => "version-sync"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const versionSyncCommand = Command.make(
  "version-sync",
  {
    pruneBackups: Flag.Boolean("prune-tsgo-backups").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Only prune stale effect-tsgo binary backups under ./node_modules")
    ),
    checkRuntime: Flag.Boolean("check-runtime").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Only verify that bun --version matches the repository .bun-version")
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withAlias("w"),
      Flag.withDescription("Rewrite every place that differs from its source")
    ),
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDefault(false),
      Flag.withAlias("d"),
      Flag.withDescription("List what --write would rewrite, and pass")
    ),
    skipNetwork: Flag.Boolean("skip-network").pipe(
      Flag.withDefault(false),
      Flag.withAlias("s"),
      Flag.withDescription("Leave out the Bun checksum and the Effect release commit, which only a server knows")
    ),
  },
  Effect.fn(function* ({ checkRuntime, pruneBackups, ...flags }) {
    if (pruneBackups) {
      const path = yield* Path.Path;
      return yield* pruneTsgoBackups(path.resolve("."));
    }
    const program = Effect.gen(function* () {
      const root = yield* findRepoRoot();
      if (checkRuntime) {
        const version = yield* checkBunRuntimeVersion(root);
        return yield* Console.log(`bun-version: .bun-version=${version}; bun --version=${version}`);
      }
      return yield* syncVersions(root, flags);
    });
    yield* program.pipe(
      Effect.catchTags({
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
    "Compare and rewrite the Bun, Node, Biome, Turbo, Effect and tsrs versions written in more than one place"
  )
);
