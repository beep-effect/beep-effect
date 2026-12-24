/**
 * Bounded installed dependency snapshots and independent integrity checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { OutputBound, runCapturedStreams } from "@beep/repo-cli-kit/process/index";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { CacheCommandError } from "./Cache.errors.ts";
import { CacheDependencyLink, CacheDependencyTree } from "./Cache.schemas.ts";
import type { CacheCensusWorkspace } from "./Cache.schemas.ts";

const countFields = S.Tuple([S.Natural, S.Natural, S.Natural, S.Natural, S.Natural]);
const decodeCountFields = S.decodeUnknownEffect(countFields);
const bound = OutputBound.make({ maxChars: 512 * 1024, truncatedNotice: "[dependency inspection overflow]" });
const digestScript =
  'set -euo pipefail; /usr/bin/tar --sort=name --format=posix --mtime=@0 --owner=0 --group=0 --numeric-owner --hard-dereference --pax-option=exthdr.name=%d/PaxHeaders/%f,delete=atime,delete=ctime -C "$1" -cf - -- node_modules | /usr/bin/sha256sum';
const countsScript =
  'set -euo pipefail; /usr/bin/find node_modules -printf "%y %s\\n" | /usr/bin/awk \'{ entries++; if ($1 == "f") { files++; bytes += $2 } else if ($1 == "l") { links++ } else if ($1 != "d") { special++ } } END { printf "%.0f %d %d %d %d\\n", bytes, files, links, entries, special }\'';
const capture = Effect.fn("CacheDependencies.capture")(function* (
  root: string,
  command: string,
  args: ReadonlyArray<string>
) {
  const result = yield* runCapturedStreams({
    command,
    args,
    cwd: root,
    extendEnv: false,
    env: { PATH: "/usr/bin", HOME: "/nonexistent", LANG: "C", LC_ALL: "C" },
    bound,
  }).pipe(Effect.timeout(Duration.minutes(15)));
  if (result.exitCode !== 0 || result.truncated || Str.trim(result.stderr) !== "")
    return yield* CacheCommandError.new(`Dependency inspection subprocess failed: ${command}.`);
  return result.stdout;
});
const physicalTree = Effect.fn("CacheDependencies.physicalTree")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(path.resolve(root), "node_modules");
  if ((yield* fs.realPath(target)) !== target || (yield* fs.stat(target)).type !== "Directory")
    return yield* CacheCommandError.new("Dependency node_modules must be a physical directory in its owning root.");
});

const inspectDependencyLink = Effect.fn("CacheDependencies.inspectLink")(function* (
  root: string,
  workspaces: ReadonlyArray<CacheCensusWorkspace>,
  relative: string,
  target: string
) {
  const path = yield* Path.Path;
  if (
    path.isAbsolute(relative) ||
    path.normalize(relative) !== relative ||
    Str.startsWith("../")(relative) ||
    path.isAbsolute(target)
  )
    return yield* CacheCommandError.new("Dependency tree contains an absolute or escaping symlink.");
  const resolved = path.relative(
    path.resolve(root),
    path.resolve(root, "node_modules", path.dirname(relative), target)
  );
  if (Str.startsWith("node_modules/")(resolved))
    return CacheDependencyLink.cases.Internal.make({ path: relative, target });

  const workspace = A.findFirst(workspaces, (row) => row.directory === resolved && row.name === relative);
  if (O.isNone(workspace))
    return yield* CacheCommandError.new("Dependency symlink does not target its declared workspace.");
  return CacheDependencyLink.cases.Workspace.make({ path: relative, target, workspace: workspace.value.directory });
});
const decodeDependencyCounts = S.decodeUnknownEffect(S.Array(S.FiniteFromString));

const decodeDependencyLinkPairs = S.decodeUnknownEffect(S.Array(S.Tuple([S.NonEmptyString, S.NonEmptyString])));

const decodeDependencyDigest = S.decodeUnknownEffect(CacheDependencyTree.fields.sha256);

/**
 * Inspect a complete dependency view without following its symlinks.
 *
 * **Example** (Plan a bounded tree inspection)
 *
 * ```ts
 * import { inspectCacheDependencyTree } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 * console.assert(Effect.isEffect(inspectCacheDependencyTree("/repo", [])))
 * ```
 *
 * @category queries
 * @since 0.0.0
 */
export const inspectCacheDependencyTree = Effect.fn("CacheDependencies.inspect")(function* (
  root: string,
  workspaces: ReadonlyArray<CacheCensusWorkspace>
) {
  const path = yield* Path.Path;
  yield* physicalTree(root);
  const counts = yield* capture(root, "/usr/bin/bash", ["-c", countsScript]).pipe(
    Effect.map(Str.trim),
    Effect.map(Str.split(" ")),
    Effect.flatMap(decodeDependencyCounts),
    Effect.flatMap(decodeCountFields)
  );
  const [bytes, regularFiles, linkCount, entries, special] = counts;
  if (bytes > 16 * 1024 * 1024 * 1024 || regularFiles > 400000 || entries > 600000 || linkCount > 4096 || special !== 0)
    return yield* CacheCommandError.new(
      "Dependency tree exceeded its byte/entry/link bound or contains a special file."
    );
  const encoded = yield* capture(root, "/usr/bin/find", ["node_modules", "-type", "l", "-printf", "%P\\0%l\\0"]);
  const rows = encoded === "" ? [] : A.chunksOf(A.dropRight(Str.split("\0")(encoded), 1), 2);
  const pairs = yield* decodeDependencyLinkPairs(rows);
  if (pairs.length !== linkCount || Str.includes("\ufffd")(encoded))
    return yield* CacheCommandError.new("Dependency link inventory is incomplete or not valid text.");
  const links = yield* Effect.forEach(
    A.sort(pairs, Order.Tuple([Order.String, Order.String])),
    ([relative, target]) => inspectDependencyLink(root, workspaces, relative, target),
    { concurrency: 1 }
  );
  const digest = yield* capture(root, "/usr/bin/bash", [
    "-c",
    digestScript,
    "cache-dependency-digest",
    path.resolve(root),
  ]).pipe(
    Effect.map(Str.trim),
    Effect.map(Str.split(" ")),
    Effect.flatMap((parts) =>
      Effect.fromOption(() => CacheCommandError.new("Missing dependency digest."))(A.head(parts))
    ),
    Effect.flatMap(decodeDependencyDigest)
  );
  return CacheDependencyTree.make({
    format: "canonical-gnu-tar/v1",
    sha256: digest,
    regularFiles,
    entries,
    bytes,
    links,
  });
}, CacheCommandError.mapError("Cannot inspect the installed dependency tree."));
