/**
 * The filesystem half of the tsconfig.json port: extends-chain loading and
 * the strict closed validator. The pure document model lives in
 * `@beep/tsconfig`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { ExtendsFailureReason, TsconfigExtendsError, TsconfigLoader } from "./TsconfigLoader.ts";
export {
  StrictCompilerOptions,
  StrictTsconfig,
  TsconfigValidationError,
  TsconfigValidator,
} from "./TsconfigValidator.ts";
