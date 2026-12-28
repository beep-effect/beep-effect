/**
 * Source-only test kit for docgen command internals.
 *
 * @internal
 * @since 0.0.0
 */

/**
 * Shared source marker and fence rendering helpers for documentation tests.
 *
 * @category testing
 * @since 0.0.0
 */
export { doctestFenceInfo, doctestSourceMarker, isDoctestSourcePath } from "@beep/repo-utils/JSDoc/DoctestSource";
export {
  fencedLineState,
  JSDocSection,
  JSDocSectionName,
  jsDocSectionBodyText,
  jsDocSectionOrder,
  jsdocCommentsFromSource,
  jsdocOwnersByStart,
  ownJSDocNodeName,
  ParseJSDocSectionsOptions,
  ParseJSDocSectionsResult,
  parseJSDocSections,
  RawJSDocSpan,
  rawJSDocSpans,
} from "@beep/repo-utils/JSDoc/JSDocSections";
export * from "../commands/Docgen/Doctest.errors.ts";
export * from "../commands/Docgen/Doctest.schemas.ts";
export * from "../commands/Docgen/Doctest.service.ts";
export * from "../commands/Docgen/index.ts";
export {
  analyzeDoctestSourceForTesting,
  classifyDoctestFence,
  DoctestFenceAnalyzerLive,
  DoctestFenceRewriterLive,
  discoverChangedDoctestFilesForTesting,
  doctestFenceFindingsForTesting,
  makeDoctestAnalyzerLayer,
  makeDoctestRewriterLayer,
  planConsoleRewrites,
  quotedDoctestName,
  rewriteDoctestSourceForTesting,
  scanDoctestFencesForTesting,
  validateDoctestAssertions,
} from "../commands/Docgen/internal/Doctest.ts";
export { checkExampleTypes, exampleTypeFaults } from "../commands/Docgen/internal/DoctestTypes.ts";
export { getDeclaredJsDocs } from "../commands/Docgen/internal/JsDocNodes.ts";
export * from "../commands/Docgen/internal/Local.ts";
export * from "../commands/Docgen/internal/Operations.ts";
export * from "../commands/Docgen/internal/Quality.ts";
export * from "../commands/Docgen/internal/Shard.ts";
