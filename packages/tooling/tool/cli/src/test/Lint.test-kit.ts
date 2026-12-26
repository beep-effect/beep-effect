/**
 * Source-only test kit for lint command internals.
 *
 * @internal
 * @since 0.0.0
 */

export * from "@beep/repo-cli/commands/Lint";
/**
 * Import graph internals of the CI binary closure, for focused tests.
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export {
  directoryOf,
  joinPath,
  makePolicyGraph,
  moduleSyntax,
  resolvePackageSubpath,
} from "../commands/Ci/PolicyFingerprintGraph.ts";
