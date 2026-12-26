/**
 * Pure lockfile parsing for all four package-manager formats — bun
 * (`bun.lock`), npm (`package-lock.json`), pnpm (`pnpm-lock.yaml`)
 * and yarn Berry (`yarn.lock`) — normalized into one unified `Lockfile`
 * model.
 *
 * **Details**
 *
 * Supported lockfile *format* versions are pnpm `lockfileVersion` 9+ and npm
 * `lockfileVersion` 3+; older formats fail typed rather than parsing into a
 * model that cannot answer resolution questions.
 *
 * Every entrypoint takes content as a string; this package performs no IO.
 *
 * **Example** (Parse a pnpm lockfile and count workspace packages)
 *
 * ```ts
 * import { Lockfile } from "@beep/lockfiles/Lockfile";
 * import * as Effect from "effect/Effect";
 *
 * const content = "lockfileVersion: '9.0'\nimporters:\n  .: {}\npackages: {}"; // the text of a pnpm-lock.yaml
 *
 * const program = Effect.gen(function* () {
 *   const lockfile = yield* Lockfile.parse(content, { format: "pnpm" });
 *   return lockfile.workspacePackages.length;
 * });
 *
 * console.log(Effect.runSync(program)); // 0
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { BunExtension } from "./BunExtension.ts";
export { ImporterDependency } from "./ImporterDependency.ts";
export { Lockfile, LockfileFramingError, LockfileParseError } from "./Lockfile.ts";
export { filenameFor, filenamesFor, fromFilename, LockfileFormat } from "./LockfileFormat.ts";
export { LockfileImporter } from "./LockfileImporter.ts";
export { PnpmCatalogPin, type PnpmCatalogs, PnpmExtension } from "./PnpmExtension.ts";
export { ResolvedPackage } from "./ResolvedPackage.ts";
export { isUnsupportedLockfileVersion, type UnsupportedLockfileVersion } from "./UnsupportedLockfileVersion.ts";
export { WorkspaceDependency } from "./WorkspaceDependency.ts";
