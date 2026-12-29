/**
 * Register deleted package names and remove them during
 * `create-package --reuse-retired-name`.
 *
 * The retired registry (`standards/changesets.retired-packages.json`) is the
 * name-reuse guard for deleted workspace names, independent of pending notes.
 * Create-package refuses
 * to mint a retired name; when the operator sanctions reuse with
 * `--reuse-retired-name`, this module removes the entry through a
 * schema-decoded rewrite so name provenance is restored with stable
 * formatting (2-space JSON, trailing newline).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import {
  RETIRED_REGISTRY_PATH,
  RetiredPackageRecord,
  RetiredPackagesRegistry,
} from "@beep/repo-cli-kit/cli/RetiredPackages";
import { DomainError } from "@beep/repo-utils";
import { A, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as S from "effect/Schema";

const RetiredPackagesRegistryFromJsonString = S.fromJsonString(RetiredPackagesRegistry, { space: 2 });
const decodeRegistryJson = S.decodeEffect(RetiredPackagesRegistryFromJsonString);
const encodeRegistryJson = S.encodeEffect(RetiredPackagesRegistryFromJsonString);

const updateRegistry = (retire: boolean) =>
  Effect.fn("RetiredNameRegistry.updateRegistry")(function* (repoRoot: string, packageName: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const registryPath = path.join(repoRoot, RETIRED_REGISTRY_PATH);
    const exists = yield* fs.exists(registryPath);
    const registry = exists
      ? yield* fs
          .readFileString(registryPath)
          .pipe(
            Effect.flatMap(decodeRegistryJson),
            Effect.mapError(DomainError.newCause(`Failed to read or decode "${registryPath}"`))
          )
      : RetiredPackagesRegistry.make({ packages: [] });
    const updated = retire
      ? A.append(
          registry.packages,
          RetiredPackageRecord.make({ name: packageName, rationale: "Workspace package retired by delete-package." })
        )
      : A.filter(registry.packages, (record) => !Str.equivalence(record.name, packageName));

    if (A.length(updated) === A.length(registry.packages)) {
      return false;
    }

    if (!exists) yield* fs.makeDirectory(path.dirname(registryPath), { recursive: true });
    const next = yield* encodeRegistryJson(RetiredPackagesRegistry.make({ packages: updated })).pipe(
      Effect.mapError(DomainError.newCause(`Failed to encode "${registryPath}"`))
    );
    yield* fs
      .writeFileString(registryPath, `${next}\n`)
      .pipe(Effect.mapError(DomainError.newCause(`Failed to write "${registryPath}"`)));
    return true;
  });

/**
 * Remove one retired package entry from the retirement registry.
 *
 * The registry body is decoded through {@link RetiredPackagesRegistry} (never
 * hand-parsed), filtered, and re-encoded with the registry's canonical
 * 2-space formatting plus trailing newline. Returns whether an entry was
 * actually removed; a name absent from the registry is a no-op.
 *
 * **Example** (Remove a sanctioned reused name)
 *
 * ```ts
 * import { removeRetiredPackageName } from "@beep/repo-cli/commands/CreatePackage/internal/RetiredNameRegistry"
 * import * as Effect from "effect/Effect";
 * const program = removeRetiredPackageName("/repo", "@beep/probe")
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const removeRetiredPackageName = updateRegistry(false);

/**
 * Reserve a deleted workspace name in the retirement registry.
 *
 * **Example** (Reserve a name)
 *
 * ```ts
 * import { retirePackageName } from "@beep/repo-cli/commands/CreatePackage/internal/RetiredNameRegistry"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(retirePackageName("/repo", "@beep/probe"))) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const retirePackageName = updateRegistry(true);
