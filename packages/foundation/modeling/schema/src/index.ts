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
 * @since 0.0.0
 */
export * as Conformance from "./Conformance/index.ts";
/**
 * Versioned credential/private-tag detection grammar.
 * @category utilities
 * @since 0.0.0
 */
export * as CredentialPatternBank from "./CredentialPatternBank/index.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./Email.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./FileExtension.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./FileName.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./FilePath/index.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./Fn/index.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./Html.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./IeeeNumber.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./LiteralKit/index.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./LocalDate/index.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./MappedLiteralKit/index.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./Markdown.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./MimeType.ts";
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
 * @since 0.0.0
 */
export * from "./Port.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./PosixPath.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./SafeRemoteHost.ts";
/**
 * @since 0.0.0
 * @category utilities
 */
export * as SchemaUtils from "./SchemaUtils/index.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./Sha256.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./Slug.ts";
/**
 * @since 0.0.0
 * @category validation
 */
export * from "./URL.ts";
