/**
 * Removes the build outputs, caches and installed packages of this checkout.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { workspaceMembers } from "@beep/repo-cli-kit/RepoWorkspaces";
import { DomainError, findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Str from "effect/String";

const ROOT_OUTPUTS = ["node_modules", ".turbo", "dist", "docs/generated"];
const WORKSPACE_OUTPUTS = [
  ".tsbuildinfo",
  "tsconfig.tsbuildinfo",
  "build",
  "dist",
  "docs",
  ".next",
  "coverage",
  ".turbo",
  "node_modules",
];

/**
 * CLI command that removes the outputs of the root and of each workspace.
 *
 * **Details**
 *
 * `git clean` does the removal, so a tracked file stays and a link into another checkout is not followed. It also
 * leaves another Git repository inside an output alone; the command names each output it left for that reason.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the purge command name"
 * import { purgeCommand } from "@beep/repo-cli/commands/Purge"
 *
 * purgeCommand.name // => "purge"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const purgeCommand = Command.make(
  "purge",
  {
    lock: Flag.Boolean("lock").pipe(
      Flag.withDefault(false),
      Flag.withAlias("l"),
      Flag.withDescription("Also remove root bun.lock")
    ),
  },
  Effect.fn(function* ({ lock }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const git = yield* Git;
    const root = yield* findRepoRoot();
    const members = yield* workspaceMembers(root).pipe(
      Effect.mapError(DomainError.newCause("Failed to discover workspace packages"))
    );
    const outputs = A.flatMap(members, (member) =>
      A.map(WORKSPACE_OUTPUTS, (name) => path.join(path.relative(root, member.path), name))
    );
    const targets = [...ROOT_OUTPUTS, ...outputs];
    const paths = A.map(targets, (target) => `:(literal)${target}`);
    yield* git
      .clean(root, { directories: true, ignored: true, paths })
      .pipe(Effect.mapError(DomainError.newCause("Failed to remove the build outputs")));
    const present = yield* Effect.filter(targets, (target) => fs.exists(path.join(root, target)), { concurrency: 32 });
    const tracked = yield* git
      .lsFiles(root, { pathspec: paths })
      .pipe(Effect.mapError(DomainError.newCause("Failed to list the tracked files")));
    const left = A.filter(
      present,
      (target) => !A.some(tracked, (entry) => entry.path === target || Str.startsWith(`${target}/`)(entry.path))
    );
    if (lock) {
      yield* fs
        .remove(path.join(root, "bun.lock"), { force: true })
        .pipe(Effect.mapError(DomainError.newCause("Failed to remove bun.lock")));
    }
    if (A.isReadonlyArrayNonEmpty(left)) {
      yield* Console.log(`Left ${A.length(left)} output(s) that hold another Git repository: ${A.join(left, ", ")}`);
    }
    yield* Console.log(`Purged the root and ${A.length(members)} workspace(s). Run bun install to restore them.`);
  })
).pipe(Command.withDescription("Remove root and workspace build artifacts"));
