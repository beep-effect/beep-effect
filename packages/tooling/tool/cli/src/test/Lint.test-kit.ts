/**
 * Source-only test kit for lint command internals.
 *
 * @internal
 * @since 0.0.0
 */

export * from "@beep/repo-cli/commands/Lint";
/** @internal @category testing @since 0.0.0 */
export { validateLintProgramAssignment } from "../commands/Lint/internal/LintProgramAssignment.ts";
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
} from "../commands/Lint/internal/PolicyFingerprintGraph.ts";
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
/**
 * Schema-first candidate detectors, exposed for focused classification tests.
 *
 * @category testing
 * @since 0.0.0
 */
export { SchemaFirstDetectors } from "../commands/Lint/internal/SchemaFirstDetectors.ts";
/**
 * Schema-first inventory merge and semantic chunk release, exposed so tests can drive `--write`
 * regeneration on fixture documents and the release with a recording heap.
 *
 * @category testing
 * @since 0.0.0
 */
export { mergeSchemaFirstInventory, releaseRetiredSemanticChunk } from "../commands/Lint/internal/SchemaFirstScan.ts";
/**
 * Schema-class shape detectors (brand and plain-data kinds), exposed so tests can drive them on fixtures.
 *
 * @category testing
 * @since 0.0.0
 */
export { SchemaFirstSchemaClass } from "../commands/Lint/internal/SchemaFirstSchemaClass.ts";
/**
 * Schema-first rendering adapter, exposed so tests can drive fallback render paths directly.
 *
 * @category testing
 * @since 0.0.0
 */
export { SchemaFirstRender } from "../commands/Lint/SchemaFirst.render.ts";
