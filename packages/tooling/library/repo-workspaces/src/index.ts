/**
 * Workspace reads as Effect services: find the workspace root, list its
 * packages, and order them by the dependencies between them.
 *
 * **Example** (List workspace package names with Effect services)
 *
 * ```ts
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { WorkspaceDiscovery, WorkspaceRoot } from "@beep/repo-workspaces";
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 *
 * const DiscoveryLayer = WorkspaceDiscovery.layer().pipe(
 *   Layer.provide(WorkspaceRoot.layer),
 *   Layer.provide(NodeServices.layer),
 * );
 *
 * const program = Effect.gen(function* () {
 *   const discovery = yield* WorkspaceDiscovery;
 *   const packages = yield* discovery.listPackages;
 *   return packages.map((pkg) => pkg.name);
 * }).pipe(Effect.provide(DiscoveryLayer));
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { CyclicDependencyError, DependencyGraph } from "./DependencyGraph.ts";
export {
  PackageNotFoundError,
  WorkspaceDiscovery,
  WorkspaceDiscoveryError,
  type WorkspaceDiscoveryFailure,
  type WorkspaceDiscoveryOptions,
  type WorkspaceDiscoveryShape,
  WorkspaceInfo,
  type WorkspaceLookupFailure,
  WorkspacePatternError,
} from "./WorkspaceDiscovery.ts";
export { PublishConfig, WorkspacePackage } from "./WorkspacePackage.ts";
export {
  WorkspacePatternReadError,
  WorkspacePatternReadFailureKind,
  WorkspacePatterns,
} from "./WorkspacePatterns.ts";
export {
  type FindWorkspaceRootOptions,
  WORKSPACE_MARKERS,
  WorkspaceRoot,
  WorkspaceRootNotFoundError,
  type WorkspaceRootShape,
} from "./WorkspaceRoot.ts";
