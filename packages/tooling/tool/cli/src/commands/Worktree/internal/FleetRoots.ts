/**
 * Resolution of the per-repository fleet discovery roots.
 *
 * Precedence: `BEEP_FLEET_ROOTS` (a `:`-separated path list, for tests and
 * timer units), then `<state>/beep/fleet/<repo-key>/roots.json`, where
 * `<repo-key>` is the `host__owner__name` key.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  checkoutRepositoryFromRemoteUrl,
  checkoutRepositoryStateKey,
  resolveWorkstationStateDir,
} from "../../../internal/state/WorkstationState.ts";
import { WorktreeCommandError } from "../Worktree.errors.ts";
import { ConfiguredFleetRoots, FleetRootEntry, FleetRootsDocument } from "./FleetRoots.schemas.ts";
import type * as PlatformError from "effect/PlatformError";
import type { CheckoutRepository, CheckoutRepositoryKey } from "../../../internal/state/WorkstationState.ts";

const FLEET_ROOTS_ENV = "BEEP_FLEET_ROOTS";

const FLEET_STATE_ROOT_ENV = "BEEP_FLEET_STATE_ROOT";

// `/p/beep-effect*` is the root `/p` with prefix `beep-effect`; any other entry is an unfiltered root.
// Entries stay in encoded form: `readConfiguredFleetRoots` decodes them, which refuses a relative path.
const parseRootEntry = (entry: string): typeof FleetRootEntry.Encoded =>
  pipe(
    Str.lastIndexOf("/")(entry),
    O.filter((slash) => slash > 0 && Str.endsWith("*")(entry)),
    O.match({
      onNone: () => ({ path: entry }),
      onSome: (slash) => ({ path: Str.slice(0, slash)(entry), namePrefix: Str.slice(slash + 1, -1)(entry) }),
    })
  );

/**
 * Parse a `BEEP_FLEET_ROOTS` path list.
 *
 * **Details**
 *
 * Entries are `:`-separated and trimmed; empty entries are dropped. An entry
 * whose last segment ends in `*` names a prefix-matched root: `/p/beep-effect*`
 * is the root `/p` admitting only children named `beep-effect…`.
 *
 * **Example** (The workstation's three roots)
 *
 * ```ts
 * import { parseFleetRootsPathList } from "@beep/repo-cli/test/Worktree"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 *
 * const roots = parseFleetRootsPathList("/p/beep-effect*:/p/beep/seats:/p/beep/lanes")
 * const prefixes = O.map(roots, A.map((entry) => entry.namePrefix ?? "*"))
 * console.log(O.getOrElse(prefixes, A.empty)) // ["beep-effect", "*", "*"]
 * ```
 *
 * @param value - Raw `BEEP_FLEET_ROOTS` value.
 * @returns The parsed, not yet validated roots, or `O.none()` when the list holds no entry.
 * @category parsing
 * @since 0.0.0
 */
export const parseFleetRootsPathList = (
  value: string
): O.Option<A.NonEmptyReadonlyArray<typeof FleetRootEntry.Encoded>> => {
  const entries = pipe(Str.split(value, ":"), A.map(Str.trim), A.filter(Str.isNonEmpty), A.map(parseRootEntry));
  return A.isReadonlyArrayNonEmpty(entries) ? O.some(entries) : O.none();
};

/**
 * The shared repository key is `host__owner__name`.
 *
 * **Example** (Key the main repository)
 *
 * ```ts
 * import { fleetRepositoryKey } from "@beep/repo-cli/test/Worktree"
 *
 * console.log(fleetRepositoryKey({ host: "github.com", owner: "beep-effect", name: "beep-effect" }))
 * // "github.com__beep-effect__beep-effect"
 * ```
 *
 * @param repository - The repository the fleet belongs to.
 * @returns The state-directory key.
 * @category formatting
 * @since 0.0.0
 */
export const fleetRepositoryKey: (repository: CheckoutRepositoryKey) => string = checkoutRepositoryStateKey;

const fleetStateDirectory = Effect.fn("FleetRoots.stateDirectory")(function* (repository: CheckoutRepositoryKey) {
  const root = yield* resolveWorkstationStateDir({ override: FLEET_STATE_ROOT_ENV, store: "fleet" }).pipe(
    Effect.mapError(WorktreeCommandError.new("Failed to resolve the fleet state directory."))
  );
  return `${root}/${fleetRepositoryKey(repository)}`;
});

const decodeRootsDocument = S.decodeUnknownEffect(S.fromJsonString(FleetRootsDocument));
const decodeRootEntries = S.decodeUnknownEffect(S.NonEmptyArray(FleetRootEntry));

const readOptionalFleetStateFile = Effect.fn("FleetRoots.readOptionalStateFile")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString(file).pipe(
    Effect.asSome,
    Effect.catchTag("PlatformError", (error) =>
      error.reason._tag === "NotFound"
        ? Effect.succeedNone
        : Effect.fail(WorktreeCommandError.make({ message: `Failed to read ${file}.`, path: file, cause: error }))
    )
  );
});

const readRootsFile = Effect.fn("FleetRoots.readFile")(function* (repository: CheckoutRepository) {
  const path = yield* Path.Path;
  const directory = yield* fleetStateDirectory(repository);
  const file = path.join(directory, "roots.json");
  const content = yield* readOptionalFleetStateFile(file);
  if (O.isNone(content)) {
    return O.none<ConfiguredFleetRoots>();
  }
  const document = yield* decodeRootsDocument(content.value).pipe(
    Effect.mapError(WorktreeCommandError.new(`Failed to decode ${file} as a fleet roots document.`, { path: file }))
  );
  return ConfiguredFleetRoots.makeOption({ source: "file", roots: document.roots });
});

/**
 * Read the configured roots list: `BEEP_FLEET_ROOTS`, then `roots.json`.
 *
 * **Details**
 *
 * `O.none()` means "not configured": the caller keeps its derived root. A
 * `roots.json` that exists but does not decode fails loudly instead of
 * silently shrinking the fleet. Without a repository identity (a local-path
 * origin) only the environment is consulted.
 *
 * **Example** (Build the read)
 *
 * ```ts
 * import { readConfiguredFleetRoots } from "@beep/repo-cli/test/Worktree"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * console.log(Effect.isEffect(readConfiguredFleetRoots(O.none()))) // true
 * ```
 *
 * @param repository - The repository whose `roots.json` is consulted, when known.
 * @returns The configured roots and their source, or `O.none()`.
 * @category utilities
 * @since 0.0.0
 */
export const readConfiguredFleetRoots = Effect.fn("FleetRoots.readConfigured")(function* (
  repository: O.Option<CheckoutRepository>
): Effect.fn.Return<O.Option<ConfiguredFleetRoots>, WorktreeCommandError, FileSystem.FileSystem | Path.Path> {
  const fromEnv = yield* Config.option(Config.String(FLEET_ROOTS_ENV)).pipe(
    Effect.mapError(WorktreeCommandError.new(`Failed to read ${FLEET_ROOTS_ENV}.`))
  );
  const envRoots = O.flatMap(fromEnv, parseFleetRootsPathList);
  if (O.isSome(envRoots)) {
    const roots = yield* decodeRootEntries(envRoots.value).pipe(
      Effect.mapError(WorktreeCommandError.new(`${FLEET_ROOTS_ENV} must list absolute directories.`))
    );
    return ConfiguredFleetRoots.makeOption({ source: "env", roots });
  }
  return O.isSome(repository) ? yield* readRootsFile(repository.value) : O.none();
});

// The `[remote "origin"]` section body runs to the next `[` section header or the end of the text.
const ORIGIN_SECTION = /^\s*\[\s*remote\s+"origin"\s*\]\s*$([^[]*)/mu;
const URL_ENTRY = /^\s*url\s*=\s*(.+?)\s*$/mu;

/**
 * Read the `origin` URL from git config text without spawning git.
 *
 * **Example** (A clone's `.git/config`)
 *
 * ```ts
 * import { originUrlFromGitConfig } from "@beep/repo-cli/test/Worktree"
 * import * as O from "effect/Option"
 *
 * const config = '[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:beep-effect/beep-effect.git\n'
 * console.log(O.getOrNull(originUrlFromGitConfig(config))) // "git@github.com:beep-effect/beep-effect.git"
 * ```
 *
 * @param config - The text of a `.git/config` file.
 * @returns The first `url` of the `[remote "origin"]` section, or `O.none()`.
 * @category parsing
 * @since 0.0.0
 */
export const originUrlFromGitConfig = (config: string): O.Option<string> =>
  pipe(
    Str.match(ORIGIN_SECTION)(config),
    O.flatMap((section) => O.fromUndefinedOr(section[1])),
    O.flatMap(Str.match(URL_ENTRY)),
    O.flatMap((entry) => O.fromUndefinedOr(entry[1]))
  );

const isAbsentEntryReason = S.is(S.Literals(["NotFound", "BadResource"]));
/**
 * Treat a missing path or a path through a file as absent and propagate other failures.
 *
 * **Example** (Reference the reader)
 *
 * ```ts
 * import { optionalWhenAbsent } from "@beep/repo-cli/test/Worktree"
 *
 * console.log(typeof optionalWhenAbsent) // "function"
 * ```
 *
 * @param read - Filesystem operation.
 * @returns The result when the path exists.
 * @category utilities
 * @since 0.0.0
 */
export const optionalWhenAbsent = <A, R>(
  read: Effect.Effect<A, PlatformError.PlatformError, R>
): Effect.Effect<O.Option<A>, PlatformError.PlatformError, R> =>
  read.pipe(
    Effect.asSome,
    Effect.catchIf((error) => isAbsentEntryReason(error.reason._tag), constant(Effect.succeedNone))
  );

/**
 * Read the configured fetch URL and propagate unreadable metadata.
 *
 * **Example** (Reference the reader)
 *
 * ```ts
 * import { readCloneOriginUrlStrict } from "@beep/repo-cli/test/Worktree"
 *
 * console.log(typeof readCloneOriginUrlStrict) // "function"
 * ```
 *
 * @param clone - Clone root.
 * @returns The configured origin when present.
 * @category utilities
 * @since 0.0.0
 */
export const readCloneOriginUrlStrict = Effect.fnUntraced(function* (clone: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* optionalWhenAbsent(fs.readFileString(path.join(clone, ".git", "config")));
  return O.flatMap(config, originUrlFromGitConfig);
});

/**
 * Read the fetch URL when the clone metadata is available.
 *
 * **Example** (Reference the reader)
 *
 * ```ts
 * import { readCloneOriginUrl } from "@beep/repo-cli/test/Worktree"
 *
 * console.log(typeof readCloneOriginUrl) // "function"
 * ```
 *
 * @param clone - Clone root.
 * @returns The origin when readable.
 * @category utilities
 * @since 0.0.0
 */
export const readCloneOriginUrl = (clone: string) => readCloneOriginUrlStrict(clone).pipe(Effect.orElseSucceed(O.none));

/**
 * Resolve a clone's fleet repository identity from its `.git/config`.
 *
 * **Details**
 *
 * Filesystem-only, for callers such as the attempt journal reader that never
 * spawn git.
 * An unreadable config or a non-github origin is `O.none()`, which leaves only
 * `BEEP_FLEET_ROOTS` able to configure the roots.
 *
 * **Example** (Build the read)
 *
 * ```ts
 * import { readCloneFleetRepository } from "@beep/repo-cli/test/Worktree"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readCloneFleetRepository("/p/beep-effect"))) // true
 * ```
 *
 * @param clone - The clone root (the directory holding `.git/`).
 * @returns The repository identity, when the origin names one.
 * @category utilities
 * @since 0.0.0
 */
export const readCloneFleetRepository = Effect.fn("FleetRoots.readCloneRepository")(function* (clone: string) {
  const url = yield* readCloneOriginUrl(clone);
  return O.flatMap(url, checkoutRepositoryFromRemoteUrl);
});
