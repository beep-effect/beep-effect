/**
 * Zero-dependency TOML 1.1.0 parsing and stringification as Effect schemas.
 *
 * **Details**
 *
 * {@link Toml} is the value-level facade (`parse`/`stringify` and the schema
 * factories); {@link TomlDiagnostic} is the structured diagnostic every
 * failure carries; the `TomlNode` classes are the lossless linear CST; the
 * four `TomlDateTime` classes model TOML's date-time types. All fallible
 * entry points — parse, stringify and the codec directions — carry typed
 * errors built from {@link TomlDiagnostic}, never a collapsed string reason
 * or an unhandled defect on malformed or adversarial input.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { Toml, TomlParseError, TomlStringifyError, TomlStringifyOptions } from "./Toml.ts";
export { TomlLocalDate, TomlLocalDateTime, TomlLocalTime, TomlOffsetDateTime } from "./TomlDateTime.ts";
export {
  TomlDiagnostic,
  TomlErrorCode,
  TomlLexErrorCode,
  TomlParseErrorCode,
  TomlSemanticErrorCode,
  TomlStringifyErrorCode,
} from "./TomlDiagnostic.ts";
export {
  TomlArray,
  TomlArrayTableHeader,
  TomlBoolean,
  TomlDateTimeLiteral,
  TomlExpression,
  TomlFloat,
  TomlInlineEntry,
  TomlInlineTable,
  TomlInteger,
  TomlKey,
  TomlKeyKind,
  TomlKeyValue,
  TomlString,
  TomlStringStyle,
  TomlTableHeader,
  TomlTrivia,
  TomlValueNode,
} from "./TomlNode.ts";
export type { TomlBoundCodec } from "./Toml.ts";
