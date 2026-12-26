/**
 * Source-only test kit for lint command internals.
 *
 * @internal
 * @since 0.0.0
 */

export * from "@beep/repo-cli/commands/Lint";
/**
 * Policy fingerprint graph internals, for focused tests.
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
  renderClosureInputs,
  resolvePackageSubpath,
} from "../commands/Ci/PolicyFingerprintGraph.ts";
/** @internal @category testing @since 0.0.0 */
export { validateLintProgramAssignment } from "../commands/Lint/internal/LintProgramAssignment.ts";
/**
 * Policy fingerprint JSON rendering, for focused tests.
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export { renderJsonDocument } from "../commands/Lint/internal/PolicyFingerprintJson.ts";
/**
 * Policy fingerprint root-file routing, for focused and live completeness tests.
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export {
  codeStringLiterals,
  moduleRootFileReads,
  POLICY_ROOT_FILE_ROUTES,
  POLICY_SHARED_ROOT_FILES,
} from "../commands/Lint/internal/PolicyRootFiles.ts";
