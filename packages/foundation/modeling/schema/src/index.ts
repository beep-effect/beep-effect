/**
 * Public entry point for shared schema helpers, codecs, and value objects.
 *
 * @packageDocumentation
 * @category schemas
 * @since 0.0.0
 */

/**
 * Specification-grounded conformance models and annotation helpers.
 *
 * @category specifications
 */
export * as Conformance from "./Conformance/index.ts"
/**
 * @category validation
 */
export * from "./Email.ts"
/**
 * @category validation
 */
export * from "./FileExtension.ts"
/**
 * @category validation
 */
export * from "./FileName.ts"
/**
 * @category validation
 */
export * from "./FilePath/index.ts"
/**
 * @category validation
 */
export * from "./Fn/index.ts"
/**
 * @category validation
 */
export * from "./Html.ts"
/**
 * @category validation
 */
export * from "./IeeeNumber.ts"
/**
 * @category validation
 */
export * from "./LiteralKit/index.ts"
/**
 * @category validation
 */
export * from "./LocalDate/index.ts"
/**
 * @category validation
 */
export * from "./MappedLiteralKit/index.ts"
/**
 * @category validation
 */
export * from "./Markdown.ts"
/**
 * @category validation
 */
export * from "./MimeType.ts"
/**
 * Transport-layer port number schema.
 *
 * **Example** (Decode a port number)
 *
 * ```ts import.meta.vitest name="Decode a port number"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 * import { Port } from "@beep/schema/Port"
 *
 * const port = await Effect.runPromise(S.decodeUnknownEffect(Port)(443))
 * port // => 443
 * ```
 *
 * @category validation
 */
export * from "./Port.ts"
/**
 * @category validation
 */
export * from "./PosixPath.ts"
/**
 * @category validation
 */
export * from "./SafeRemoteHost.ts"
/**
 * @category utilities
 */
export * as SchemaUtils from "./SchemaUtils/index.ts"
/**
 * @category validation
 */
export * from "./Sha256.ts"
/**
 * @category validation
 */
export * from "./Slug.ts"
/**
 * @category validation
 */
export * from "./URL.ts"
