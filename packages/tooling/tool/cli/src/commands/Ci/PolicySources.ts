/**
 * The live checkout as the import graph reads it: files, directory listings,
 * and the workspace manifests with their `exports` and `imports` maps.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { Jsonc } from "@beep/jsonc/Jsonc";
import { workspaceDirectories } from "@beep/repo-cli-kit/RepoWorkspaces";
import { FsUtils, GlobOptions } from "@beep/repo-utils";
import { normalizePath } from "@beep/schema";
import { A, O } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as MutableHashMap from "effect/MutableHashMap";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { PolicyFingerprintError, PolicyWorkspace } from "./PolicyFingerprintGraph.schemas.ts";
import type { PolicySourceTree } from "./PolicyFingerprintGraph.ts";

const $I = $RepoCliId.create("commands/Lint/PolicyFingerprint");

class WorkspaceManifest extends S.Opaque<WorkspaceManifest, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String.pipe(S.optionalKey),
    scripts: S.Record(S.String, S.String).pipe(S.optionalKey),
    exports: S.Unknown.pipe(S.optionalKey),
    imports: S.Unknown.pipe(S.optionalKey),
  }).pipe($I.annoteSchema("WorkspaceManifest", { description: "The manifest fields the fingerprint reads." }))
) {}

/**
 * Parse JSONC text, naming the file in the failure.
 *
 * **Example** (Parse text that has a trailing comma)
 *
 * ```ts
 * import { parseJsonc } from "@beep/repo-cli/commands/Ci/PolicySources"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.runSync(parseJsonc("turbo.json")('{ "ui": "stream", }'))) // { ui: "stream" }
 * ```
 *
 * @internal
 * @param file - Repo-relative path the failure message names.
 * @returns A function from the JSONC source to an effect with the parsed value.
 * @category decoding
 * @since 0.0.0
 */
export const parseJsonc = (file: string) => (text: string) =>
  Jsonc.parse(text).pipe(
    Effect.mapError((cause) => PolicyFingerprintError.make({ message: `Cannot parse ${file}`, cause }))
  );

/**
 * Decode the manifest fields a workspace entry carries.
 *
 * **Example** (Read a package name)
 *
 * ```ts
 * import { decodeManifest } from "@beep/repo-cli/commands/Ci/PolicySources"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.runSync(decodeManifest({ name: "@beep/x" })).name) // "@beep/x"
 * ```
 *
 * @internal
 * @category decoding
 * @since 0.0.0
 */
export const decodeManifest = S.decodeUnknownEffect(WorkspaceManifest);

/**
 * Turn a decoding cause into a failure that names the file.
 *
 * **Example** (Name the file that did not decode)
 *
 * ```ts
 * import { decodeFailure } from "@beep/repo-cli/commands/Ci/PolicySources"
 *
 * console.log(decodeFailure("package.json")("not an object").message) // "Cannot decode package.json"
 * ```
 *
 * @internal
 * @param file - Repo-relative path the failure message names.
 * @returns A function from the decoding cause to the typed failure.
 * @category errors
 * @since 0.0.0
 */
export const decodeFailure = (file: string) => (cause: unknown) =>
  PolicyFingerprintError.make({ message: `Cannot decode ${file}`, cause });

/**
 * Order record entries by their string key.
 *
 * **Example** (Sort entries by key)
 *
 * ```ts
 * import { byEntryKey } from "@beep/repo-cli/commands/Ci/PolicySources"
 * import * as A from "effect/Array"
 *
 * const entries: ReadonlyArray<readonly [string, number]> = [["b", 1], ["a", 2]]
 * console.log(A.sort(entries, byEntryKey<number>())) // [["a", 2], ["b", 1]]
 * ```
 *
 * @internal
 * @returns An order over entries that ignores their values.
 * @category utilities
 * @since 0.0.0
 */
export const byEntryKey = <V>(): Order.Order<readonly [string, V]> =>
  Order.mapInput(Order.String, (entry: readonly [string, V]) => entry[0]);

/**
 * Read files relative to `root`, failing with the relative path.
 *
 * **Example** (Make a reader for a checkout)
 *
 * ```ts
 * import { rootFileReader } from "@beep/repo-cli/commands/Ci/PolicySources"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(rootFileReader("/repo"))) // true
 * ```
 *
 * @internal
 * @category constructors
 * @since 0.0.0
 */
export const rootFileReader = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return (file: string) =>
    fs
      .readFileString(path.join(root, file))
      .pipe(Effect.mapError((cause) => PolicyFingerprintError.make({ message: `Cannot read ${file}`, cause })));
});

/**
 * Read every workspace with its manifest scripts, sorted by package name.
 *
 * **Example** (Read the workspaces of a checkout)
 *
 * ```ts
 * import { readWorkspaceEntries } from "@beep/repo-cli/commands/Ci/PolicySources"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readWorkspaceEntries("/repo"))) // true
 * ```
 *
 * @internal
 * @category workflows
 * @since 0.0.0
 */
export const readWorkspaceEntries = Effect.fnUntraced(function* (root: string) {
  const path = yield* Path.Path;
  const read = yield* rootFileReader(root);
  const directories = yield* workspaceDirectories(root).pipe(
    Effect.mapError((cause) => PolicyFingerprintError.make({ message: "Cannot resolve workspaces", cause }))
  );
  const workspaces = yield* Effect.forEach(
    A.sort(HashMap.toEntries(directories), byEntryKey<string>()),
    Effect.fnUntraced(function* ([name, directory]) {
      const relative: string = normalizePath(path.relative(root, directory));
      const file = `${relative}/package.json`;
      const read6 = yield* read(file);
      const parsedJsonc2 = yield* parseJsonc(file)(read6);
      const manifest = yield* decodeManifest(parsedJsonc2).pipe(Effect.mapError(decodeFailure(file)));
      return {
        workspace: PolicyWorkspace.make({
          name,
          directory: relative,
          exports: manifest.exports,
          imports: manifest.imports,
        }),
        scripts: manifest.scripts ?? {},
      };
    }),
    { concurrency: 1 }
  );
  return workspaces;
});

const liveTree = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fsUtils = yield* FsUtils;
  const listings = MutableHashMap.empty<string, ReadonlyArray<string>>();
  const read = Effect.fnUntraced(
    function* (file: string) {
      const absolute = path.join(root, file);
      if (!(yield* fs.exists(absolute))) return O.none<string>();
      const info = yield* fs.stat(absolute);
      return info.type === "File" ? yield* Effect.asSome(fs.readFileString(absolute)) : O.none<string>();
    },
    (effect, file) =>
      effect.pipe(Effect.mapError((cause) => PolicyFingerprintError.make({ message: `Cannot read ${file}`, cause })))
  );
  const glob = Effect.fnUntraced(
    function* (directory: string) {
      const absolute = path.join(root, directory);
      if (!(yield* fs.exists(absolute))) return A.empty<string>();
      const files = yield* fsUtils.globFiles(
        "**/*",
        GlobOptions.make({ cwd: absolute, dot: true, ignore: ["**/node_modules/**"] })
      );
      const listed = A.sort(
        A.map(files, (file) => `${directory}/${normalizePath(file)}`),
        Order.String
      );
      MutableHashMap.set(listings, directory, listed);
      return listed;
    },
    (effect, directory) =>
      effect.pipe(
        Effect.mapError((cause) => PolicyFingerprintError.make({ message: `Cannot list ${directory}`, cause }))
      )
  );
  const tree: PolicySourceTree = {
    read,
    files: (directory) =>
      O.match(MutableHashMap.get(listings, directory), {
        onSome: Effect.succeed,
        onNone: () => glob(directory),
      }),
  };
  return tree;
});

/**
 * The live checkout under `root` as a policy source tree.
 *
 * **Details**
 *
 * Reads files and lists directories (ignoring `node_modules`) relative to the
 * root, caching each directory listing. Other import-graph consumers, such as
 * the CI binary closure digest, walk the same tree the fingerprint walks.
 *
 * **Example** (Read the live source tree)
 *
 * ```ts
 * import { livePolicySourceTree } from "@beep/repo-cli/commands/Ci/PolicySources"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(livePolicySourceTree("/repo"))) // true
 * ```
 *
 * @param root - The repository root.
 * @returns A source tree reading the live checkout.
 * @category constructors
 * @since 0.0.0
 */
export const livePolicySourceTree = liveTree;

/**
 * Every workspace package under `root`: name, repo-relative directory and the
 * raw `exports` and `imports` maps an import walk resolves specifiers through.
 *
 * **Example** (Read the workspaces)
 *
 * ```ts
 * import { readPolicyWorkspaces } from "@beep/repo-cli/commands/Ci/PolicySources"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readPolicyWorkspaces("/repo"))) // true
 * ```
 *
 * @param root - The repository root.
 * @returns The workspaces, sorted by package name.
 * @category workflows
 * @since 0.0.0
 */
export const readPolicyWorkspaces = Effect.fn("readPolicyWorkspaces")(function* (root: string) {
  const entries = yield* readWorkspaceEntries(root);
  return A.map(entries, (entry) => entry.workspace);
});
