/**
 * TypeScript tsconfig.json document model with tsc merge semantics.
 *
 * **Details**
 *
 * `TsconfigJson` and `CompilerOptions` are the string-level document schemas
 * (TS 6.0.3 × schemastore), `TsconfigJsonFromString` parses JSONC text, and
 * `ResolvedTsconfig` reproduces tsc's `extends` merge as pure string
 * transforms. Nothing here performs IO.
 *
 * **Example** (Decode a tsconfig.json document)
 *
 * ```ts
 * import { TsconfigJsonFromString } from "@beep/tsconfig/TsconfigJson";
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema";
 *
 * const program = S.decodeEffect(TsconfigJsonFromString)('{ "compilerOptions": { "target": "ES2022" } }');
 *
 * console.log(Effect.runSync(program).compilerOptions?.target);
 * // => "es2022"
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export {
  ClosedCompilerOptions,
  CompilerOptions,
  Jsx,
  Lib,
  Module,
  ModuleDetection,
  ModuleResolution,
  NewLine,
  Target,
} from "./CompilerOptions.ts";
export { ResolvedTsconfig } from "./ResolvedTsconfig.ts";
export {
  ClosedTsconfigJson,
  FallbackPolling,
  Reference,
  TsconfigJson,
  TsconfigJsonFromString,
  TsconfigParseError,
  TypeAcquisition,
  WatchDirectory,
  WatchFile,
  WatchOptions,
} from "./TsconfigJson.ts";
