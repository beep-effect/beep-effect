/**
 * Bulk workspace identity registration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { DomainError } from "@beep/repo-utils";
import { A } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import { CreatePackageIdentityRegistration } from "./IdentityRegistration.ts";

/**
 * Register every workspace package missing from the identity composer
 * registry, returning the slugs that were registered.
 *
 * **Example** (Register missing workspace packages)
 *
 * ```ts
 * import { registerMissingWorkspaceIdentityPackages } from "@beep/repo-cli/commands/CreatePackage/internal/IdentityBulkRegistration"
 * import * as Effect from "effect/Effect";
 * const program = registerMissingWorkspaceIdentityPackages("/repo")
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const registerMissingWorkspaceIdentityPackages = Effect.fn(
  "IdentityRegistration.registerMissingWorkspaceIdentityPackages"
)(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const identityPackagesFilePath = yield* CreatePackageIdentityRegistration.resolveIdentityPackagesFilePath(repoRoot);
  const entries = yield* CreatePackageIdentityRegistration.collectWorkspaceIdentityEntries(repoRoot);
  const absolutePath = path.join(repoRoot, identityPackagesFilePath);
  const registryContent = yield* fs
    .readFileString(absolutePath)
    .pipe(Effect.mapError(DomainError.newCause(`Failed to read "${absolutePath}"`)));
  const missing = CreatePackageIdentityRegistration.missingIdentityRegistrations(
    registryContent,
    A.map(entries, ([slug]) => slug)
  );

  for (const slug of missing) {
    yield* CreatePackageIdentityRegistration.ensureIdentityPackageRegistration(absolutePath, slug, repoRoot);
  }

  return A.sort(missing, Order.String);
});
