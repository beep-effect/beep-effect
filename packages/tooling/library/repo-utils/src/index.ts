/**
 * Effect-based monorepo utilities for repository analysis and workspace management.
 *
 * @packageDocumentation
 * @category utilities
 * @since 0.0.0
 */

/**
 * @category errors
 */
export {
  /**
   * @category errors
   */
  CyclicDependencyError,
  /**
   * @category errors
   */
  DomainError,
  /**
   * @category errors
   */
  NoSuchFileError
} from "./errors/index.ts"
/**
 * Filesystem utility service tag.
 *
 * **Example** (Import FsUtils service tag)
 *
 * ```ts
 * import { FsUtils } from "@beep/repo-utils"
 * console.log(FsUtils)
 * ```
 *
 * @category models
 */
export { FsUtils } from "./FsUtils.ts"
/**
 * Live layer for the filesystem utility service.
 *
 * **Example** (Import FsUtilsLive layer)
 *
 * ```ts
 * import { FsUtilsLive } from "@beep/repo-utils"
 * console.log(FsUtilsLive)
 * ```
 *
 * @category constructors
 */
export { FsUtilsLive } from "./FsUtils.ts"
/**
 * Service shape implemented by `FsUtils` providers.
 *
 * **Example** (Type-check FsUtilsShape keys)
 *
 * ```ts
 * import type { FsUtilsShape } from "@beep/repo-utils"
 * const key = "readJson" satisfies keyof FsUtilsShape
 * console.log(key)
 * ```
 *
 * @category models
 */
export type { FsUtilsShape } from "./FsUtils.ts"
/**
 * Options accepted by filesystem glob helpers.
 *
 * **Example** (Create GlobOptions with cwd)
 *
 * ```ts
 * import { GlobOptions } from "@beep/repo-utils"
 * const options = GlobOptions.make({ cwd: "src" })
 * console.log(options.cwd)
 * ```
 *
 * @category models
 */
export { GlobOptions } from "./FsUtils.ts"
/**
 * @category utilities
 */
export {
  /**
   * @category predicates
   */
  exists
} from "./FsUtils.ts"
/**
 * @category utilities
 */
export {
  /**
   * @category utilities
   */
  computeTransitiveClosure,
  /**
   * @category utilities
   */
  detectCycles,
  /**
   * @category utilities
   */
  topologicalSort
} from "./Graph.ts"
/**
 * @category serialization
 */
export {
  /**
   * @category serialization
   */
  jsonParse,
  /**
   * @category serialization
   */
  jsonStringifyPretty
} from "./JsonUtils.ts"
/**
 * @category utilities
 */
export {
  /**
   * @category utilities
   */
  findRepoRoot
} from "./Root.ts"
/**
 * @category utilities
 */
export {
  /**
   * @category constants
   */
  END_OF_OPTIONS,
  /**
   * @category guards
   */
  guardLiteralArg,
  /**
   * @category combinators
   */
  insertEndOfOptions,
  /**
   * @category predicates
   */
  isOptionLike
} from "./ProcessArgs.ts"
/**
 * @category utilities
 */
export { shellQuote } from "./Shell.ts"
/**
 * @category schemas
 */
export {
  /**
   * @category schemas
   */
  decodePackageJsonEffect,
  /**
   * @category parsing
   */
  readPackageJsonFile,
  /**
   * @category utilities
   */
  toSortedRecord
} from "./schemas/PackageJson.ts"
/**
 * @category schemas
 */
export {
  /**
   * @category schemas
   */
  encodePackageJsonCanonicalPrettyEffect
} from "./schemas/PackageJsonTools.ts"
/**
 * @category utilities
 */
export * from "./TSMorph/index.ts"
/**
 * @category utilities
 */
export {
  /**
   * @category utilities
   */
  collectTsConfigPaths
} from "./TsConfig.ts"
/**
 * @category utilities
 */
export * from "./TypeScript/index.ts"
