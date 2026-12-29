/**
 * Observed native toolchain and computation configuration identities.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { GitCommand } from "@beep/git/GitCommand";
import { $RepoCliId } from "@beep/identity/packages";
import { configStringOption } from "@beep/repo-cli-kit/cli/EnvConfig";
import { hashFileSha256, readContainedFileBytesNoFollow } from "@beep/repo-cli-kit/cli/FsGuards";
import { OutputBound, runCaptured } from "@beep/repo-cli-kit/process/index";
import { decodeJsoncText } from "@beep/repo-cli-kit/schema/TextCodec";
import { Sha256HexFromBytes } from "@beep/schema";
import { HostProcessArchitecture, HostProcessPlatform } from "@beep/utils";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { collectCacheWorkspaces, resolveCacheTurboBinary } from "./Cache.census.ts";
import { inspectCacheDependencyTree } from "./Cache.dependencies.ts";
import { CacheCommandError } from "./Cache.errors.ts";
import { decodeCacheExperimentText } from "./Cache.evidence.ts";
import { collectCacheRuntimeLinker } from "./Cache.linker.ts";
import {
  CacheCensusSource,
  CacheExecutablePin,
  CacheFileCreationMask,
  CacheToolchainSnapshot,
} from "./Cache.schemas.ts";

const $I = $RepoCliId.create("commands/Cache/Cache.fingerprint");

class NativeRemoteSigning extends S.Opaque<NativeRemoteSigning, { readonly brand: unique symbol }>()(
  S.Struct({
    enabled: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(true))),
    signature: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(false))),
  }).pipe(
    $I.annoteSchema("NativeRemoteSigning", {
      description: "Only native remote-cache enablement and signing policy fields.",
    })
  )
) {}

class NativeGlobalSigning extends S.Opaque<NativeGlobalSigning, { readonly brand: unique symbol }>()(
  S.Struct({ remoteCache: S.OptionFromOptionalKey(NativeRemoteSigning) }).pipe(
    $I.annoteSchema("NativeGlobalSigning", { description: "Native global configuration's optional signing policy." })
  )
) {}

class NativeSigningRoot extends S.Opaque<NativeSigningRoot, { readonly brand: unique symbol }>()(
  S.Struct({
    futureFlags: S.OptionFromOptionalKey(
      S.Struct({ globalConfiguration: S.Boolean.pipe(S.withDecodingDefaultKey(Effect.succeed(false))) })
    ),
    global: S.OptionFromOptionalKey(NativeGlobalSigning),
    remoteCache: S.OptionFromOptionalKey(NativeRemoteSigning),
  }).pipe(
    $I.annoteSchema("NativeSigningRoot", {
      description: "Native root/global signing configuration with decoded absence.",
    })
  )
) {}
const decodeNativeSigningRootText = decodeJsoncText(NativeSigningRoot);

/**
 * Read the checkout's bounded native signing requirement without retaining configuration values.
 *
 * **Details**
 * Supports both root configuration and the enabled global-configuration flag.
 * Missing, ambiguous, escaping or malformed configuration fails closed. No
 * remote request runs and no artifact key is read by this operation.
 *
 * **Example** (Inspect the native signing requirement)
 * ```ts
 * import { readCacheSignatureRequired } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 * console.assert(Effect.isEffect(readCacheSignatureRequired(".")))
 * ```
 *
 * @category queries
 * @since 0.0.0
 */
export const readCacheSignatureRequired = Effect.fn("CacheFingerprint.readSignatureRequired")(
  function* (root: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const json = yield* fs.exists(path.join(root, "turbo.json"));
    const jsonc = yield* fs.exists(path.join(root, "turbo.jsonc"));
    if (json === jsonc)
      return yield* CacheCommandError.new("Signing posture requires exactly one checkout root Turbo configuration.");
    const read = yield* readContainedFileBytesNoFollow(root, json ? "turbo.json" : "turbo.jsonc", 1024 * 1024);
    const bytes = yield* read.contents.pipe(
      Effect.fromOption(() => CacheCommandError.new("Root Turbo configuration is unavailable."))
    );
    const source = yield* decodeCacheExperimentText(bytes);
    const document = yield* decodeNativeSigningRootText(source);
    const remote = O.exists(document.futureFlags, (flags) => flags.globalConfiguration)
      ? O.flatMap(document.global, (global) => global.remoteCache)
      : document.remoteCache;
    return O.exists(remote, (configuration) => configuration.enabled && configuration.signature);
  },
  Effect.mapError(() => CacheCommandError.new("Cannot resolve the checkout's native artifact signing policy."))
);

const decodeNonEmptyString = S.decodeEffect(S.NonEmptyString);

const captureVersion = Effect.fn("CacheFingerprint.captureVersion")(function* (
  root: string,
  command: string,
  args: ReadonlyArray<string>
) {
  const searchPath = yield* configStringOption("PATH").pipe(
    Effect.flatMap(Effect.fromOption(() => CacheCommandError.new("Toolchain discovery requires PATH.")))
  );
  const result = yield* runCaptured({
    command,
    args,
    cwd: root,
    source: "stdout",
    bound: OutputBound.make({ maxChars: 16384, truncatedNotice: "[version output exceeds limit]" }),
    timeout: Duration.seconds(10),
    extendEnv: false,
    env: { PATH: searchPath, LANG: "C", LC_ALL: "C", TURBO_TELEMETRY_DISABLED: "1" },
  });
  if (result.exitCode !== 0 || result.truncated)
    return yield* CacheCommandError.new("Tool fingerprint subprocess failed or exceeded its capture bound.");
  return yield* decodeNonEmptyString(Str.trim(result.output));
}, CacheCommandError.mapError("Cannot observe tool version."));

const fingerprintExecutable = Effect.fn("CacheFingerprint.executable")(function* (root: string, executable: string) {
  const version = yield* captureVersion(root, executable, ["--version"]);
  const sha256 = yield* hashFileSha256(executable, (cause) =>
    CacheCommandError.new("Cannot hash an installed executable.", cause)
  );
  return CacheExecutablePin.make({ version, sha256 });
});

/**
 * Observe the inherited creation mask in a bounded child of the selected runtime.
 *
 * **Details**
 * The isolated child observes its inherited umask. Dotenv loading is disabled and
 * only the existing discovery environment is inherited. Invalid or failed
 * observations fail before an identity can be published.
 *
 * **Example** (Prepare a runtime observation)
 * ```ts
 * import { collectCacheFileCreationMask } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 * console.assert(Effect.isEffect(collectCacheFileCreationMask("/repo", "/tools/bun")))
 * ```
 *
 * @param root - Existing working directory for the runtime observation.
 * @param executable - Selected Bun executable or a controlled test launcher.
 * @returns The inherited POSIX creation mask.
 * @category queries
 * @since 0.0.0
 */
export const collectCacheFileCreationMask = Effect.fn("CacheFingerprint.fileCreationMask")(
  function* (root: string, executable: string) {
    const text = yield* captureVersion(root, executable, ["--no-env-file", "-p", "process.umask()"]);
    const value = yield* S.decodeEffect(S.FiniteFromString)(text);
    return yield* S.decodeEffect(CacheFileCreationMask)(value);
  },
  Effect.mapError(() => CacheCommandError.new("Cannot observe the process file creation mask."))
);
const decodeToolchainProfile = S.decodeUnknownEffect(CacheToolchainSnapshot.fields.profile);

const hashBytes = S.decodeEffect(Sha256HexFromBytes);

/**
 * Bind clone-local Git exclusions to the runtime identity, including linked worktrees.
 *
 * **Details**
 * The portable source label denotes `info/exclude` in Git's resolved common
 * directory. Missing and empty files have the same inert identity. Reads are
 * bounded to one MiB and reject symlinks and non-regular files. This observation
 * does not cover other Git configuration or prevent concurrent file mutation.
 *
 * **Example** (Observe local exclusion identity)
 *
 * ```ts
 * import { collectCacheGitExclusions } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 * const observation = collectCacheGitExclusions("/repo")
 * console.assert(Effect.isEffect(observation))
 * ```
 *
 * @category queries
 * @since 0.0.0
 */
export const collectCacheGitExclusions = Effect.fn("CacheFingerprint.gitExclusions")(function* (root: string) {
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: scrubbed env (D-19); an inherited GIT_DIR misdirects it
  const commonDirectory = yield* captureVersion(root, "git", [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  const file = yield* readContainedFileBytesNoFollow(commonDirectory, "info/exclude", S.Natural.make(1048576));
  if (file.exists && O.isNone(file.contents))
    return yield* CacheCommandError.new("Git local exclusions must be a bounded regular file or absent.");
  const contents = O.getOrElse(file.contents, () => new Uint8Array(0));
  return CacheCensusSource.make({ path: ".git/info/exclude", sha256: yield* hashBytes(contents) });
}, CacheCommandError.mapError("Cannot fingerprint Git local exclusions."));

const captureCacheTrackedDiscovery = Effect.fn("CacheFingerprint.captureTrackedDiscovery")(function* (
  root: string,
  args: ReadonlyArray<string>,
  maxChars: number,
  subject: string
) {
  const searchPath = yield* configStringOption("PATH").pipe(
    Effect.flatMap(Effect.fromOption(() => CacheCommandError.new(`${subject} requires PATH.`)))
  );
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: raw NUL-framed stdout, scrubbed env; the kit parses (D-22)
  const result = yield* runCaptured({
    command: "git",
    args,
    cwd: root,
    source: "stdout",
    bound: OutputBound.make({ maxChars, truncatedNotice: "[tracked discovery exceeds limit]" }),
    timeout: Duration.seconds(10),
    extendEnv: false,
    env: { PATH: searchPath, LANG: "C", LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0" },
  }).pipe(Effect.mapError(() => CacheCommandError.new(`${subject} is unavailable.`)));
  if (
    result.exitCode !== 0 ||
    result.truncated ||
    (Str.isNonEmpty(result.output) && !Str.endsWith("\0")(result.output))
  )
    return yield* CacheCommandError.new(`${subject} failed or exceeded its capture bound.`);
  return yield* hashBytes(new TextEncoder().encode(result.output));
});

/**
 * Bind tracked test discovery without hashing clone paths or Git index bytes.
 *
 * **Details**
 * Git emits sorted, deduplicated, NUL-delimited paths matching the opaque
 * roundtrip scanner's test pathspecs. Only their digest is retained. The probe
 * inherits no Git redirection or application environment, allows ten seconds
 * and at most one million captured characters, and refuses truncated output.
 * Empty membership is valid. This observation does not freeze later index edits.
 *
 * **Example** (Observe tracked test membership)
 *
 * ```ts
 * import { collectCacheTrackedTestMembership } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 *
 * console.assert(Effect.isEffect(collectCacheTrackedTestMembership("/repo")))
 * ```
 *
 * @param root - Repository root whose index supplies scanner candidates.
 * @returns A digest of portable discovery paths, including empty discovery.
 * @category queries
 * @since 0.0.0
 */
export const collectCacheTrackedTestMembership = Effect.fn("CacheFingerprint.trackedTestMembership")(function* (
  root: string
) {
  return yield* captureCacheTrackedDiscovery(
    root,
    ["ls-files", "--cached", "--deduplicate", "-z", "--", "*.test.ts", "*.test.tsx"],
    1048576,
    "Tracked test discovery"
  );
}, CacheCommandError.mapError("Cannot fingerprint tracked test membership."));

/**
 * Bind the complete staged source inventory through the existing Git command.
 *
 * **Details**
 * Includes paths, modes, object identities and merge stages from the scrubbed
 * ten-second, sixteen-million-character NUL-delimited listing. The conservative
 * whole-index identity covers regular source discovery without copying the
 * law's filters. Working-tree contents,
 * scanner code and baselines still require native inputs. No clone path or raw
 * index bytes enter the digest. Collection does not freeze subsequent edits.
 *
 * **Example** (Observe staged source discovery)
 *
 * ```ts
 * import { collectCacheTrackedSourceIndex } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 *
 * console.assert(Effect.isEffect(collectCacheTrackedSourceIndex("/repo")))
 * ```
 *
 * @param root - Repository root whose index supplies scanner candidates.
 * @returns A digest of the complete NUL-framed staged inventory.
 * @category queries
 * @since 0.0.0
 */
export const collectCacheTrackedSourceIndex = Effect.fn("CacheFingerprint.trackedSourceIndex")(function* (
  root: string
) {
  return yield* captureCacheTrackedDiscovery(
    root,
    GitCommand.lsFiles().redactedArgs,
    16777216,
    "Tracked source discovery"
  );
}, CacheCommandError.mapError("Cannot fingerprint tracked source inventory."));

/**
 * Observe an explicitly supported runtime matching the repository's bounded Bun pin.
 *
 * **Example** (Plan toolchain observation)
 *
 * ```ts
 * import { collectCacheToolchain } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 * console.assert(Effect.isEffect(collectCacheToolchain("/repo")))
 * ```
 *
 * @category queries
 * @since 0.0.0
 */
export const collectCacheToolchain = Effect.fn("CacheFingerprint.toolchain")(function* (root: string) {
  if ((yield* HostProcessPlatform) !== "linux" || (yield* HostProcessArchitecture) !== "x64")
    return yield* CacheCommandError.new("The cache runtime requires Linux x64.");
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const libc = yield* captureVersion(root, "getconf", ["GNU_LIBC_VERSION"]);
  const kernel = yield* captureVersion(root, "uname", ["-sr"]);
  const nodePath = yield* captureVersion(root, "node", ["-p", "process.execPath"]);
  const bunPath = yield* captureVersion(root, "bun", ["-p", "process.execPath"]);
  const turboPath = yield* resolveCacheTurboBinary(root);
  const biomePath = path.join(root, "node_modules/@biomejs/cli-linux-x64/biome");
  if (!(yield* fs.exists(biomePath))) return yield* CacheCommandError.new("The glibc Biome binary is not installed.");
  const bun = yield* fingerprintExecutable(root, bunPath);
  const declared = yield* readContainedFileBytesNoFollow(root, ".bun-version", S.Natural.make(128));
  const declaration = yield* declared.contents.pipe(
    Effect.fromOption(() => CacheCommandError.new("A regular bounded .bun-version file is required."))
  );
  if (bun.version !== Str.trim(new TextDecoder().decode(declaration)))
    return yield* CacheCommandError.new("The observed Bun runtime differs from the repository .bun-version pin.");
  const profile = yield* decodeToolchainProfile(`local-linux-x64-bun${bun.version}`);
  const fileCreationMask = yield* collectCacheFileCreationMask(root, bunPath);
  const sources = yield* Effect.forEach(
    [
      ".nvmrc",
      "bun.lock",
      "node_modules/turbo/bin/turbo",
      "node_modules/@biomejs/biome/bin/biome",
      "/usr/bin/bash",
      "/usr/bin/sh",
      "/usr/bin/ldd",
    ],
    Effect.fn("CacheFingerprint.toolSource")(function* (source) {
      return CacheCensusSource.make({
        path: source,
        sha256: yield* hashFileSha256(path.resolve(root, source), (cause) =>
          CacheCommandError.new("Cannot hash a required toolchain declaration.", cause)
        ),
      });
    }),
    { concurrency: 1 }
  );
  const workspaces = yield* collectCacheWorkspaces(root);
  return CacheToolchainSnapshot.make({
    profile,
    kernel,
    libc,
    fileCreationMask: O.some(fileCreationMask),
    bun,
    node: yield* fingerprintExecutable(root, nodePath),
    turbo: yield* fingerprintExecutable(root, turboPath),
    biome: yield* fingerprintExecutable(root, biomePath),
    runtimeLinker: yield* Effect.asSome(
      collectCacheRuntimeLinker(root, {
        bun: bunPath,
        node: nodePath,
        turbo: turboPath,
        biome: biomePath,
        bash: "/usr/bin/bash",
        sh: "/usr/bin/sh",
      })
    ),
    installedDependencies: yield* Effect.asSome(inspectCacheDependencyTree(root, workspaces)),
    trackedTestMembership: yield* Effect.asSome(collectCacheTrackedTestMembership(root)),
    trackedSourceIndex: yield* Effect.asSome(collectCacheTrackedSourceIndex(root)),
    sources: [
      CacheCensusSource.make({ path: ".bun-version", sha256: yield* hashBytes(declaration) }),
      yield* collectCacheGitExclusions(root),
      ...sources,
    ],
  });
}, CacheCommandError.mapError("Cannot fingerprint the cache runtime."));

const encodeCacheToolchainSnapshotJson = S.encodeEffect(S.fromJsonString(CacheToolchainSnapshot));

/**
 * Hash the canonical toolchain snapshot used by execution.
 *
 * **Example** (Derive a key from an observed toolchain)
 *
 * ```ts
 * import { hashCacheToolchain } from "@beep/repo-cli/commands/Cache"
 * import { collectCacheToolchain } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 *
 * const key = collectCacheToolchain(".").pipe(Effect.flatMap(hashCacheToolchain))
 * console.assert(Effect.isEffect(key))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const hashCacheToolchain = Effect.fn("CacheFingerprint.hashToolchain")(function* (
  toolchain: CacheToolchainSnapshot
) {
  const text = yield* encodeCacheToolchainSnapshotJson(toolchain);
  return yield* hashBytes(new TextEncoder().encode(text));
}, CacheCommandError.mapError("Cannot hash the observed toolchain."));
